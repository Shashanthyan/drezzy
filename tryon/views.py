import hashlib
import hmac
import mimetypes
import os
import secrets
import time
import uuid
from io import BytesIO
from datetime import timedelta
from pathlib import Path

import requests
from PIL import Image, UnidentifiedImageError
from django.conf import settings
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.http import FileResponse, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_http_methods, require_POST
from rest_framework.exceptions import ValidationError

from .models import TryOnJob
from .serializers import TryOnRequestSerializer


ROOT = settings.BASE_DIR.resolve()
PRODUCTS_DIR = (ROOT / "assets" / "products").resolve()
TRYONCLOUD_GENERATE_URL = "https://www.tryoncloud.com/api/v1/generate"
MAX_PHOTO_BYTES = 8 * 1024 * 1024
MAX_IMAGE_PIXELS = 24_000_000
MAX_RESULT_BYTES = 24 * 1024 * 1024
OWNER_COOKIE = "drezzy_tryon_owner"


def json_error(message, status):
    return JsonResponse({"error": message}, status=status, headers={"Cache-Control": "no-store"})


@ensure_csrf_cookie
@require_GET
def home(request):
    response = render(request, "index.html")
    response["Cache-Control"] = "no-cache"
    response["Referrer-Policy"] = "no-referrer"
    return response


@ensure_csrf_cookie
@require_GET
def csrf_cookie(request):
    return JsonResponse({"ready": True}, headers={"Cache-Control": "no-store"})


@require_GET
def health(request):
    return JsonResponse({"configured": bool(os.environ.get("TRYONCLOUD_API_KEY", "").strip())}, headers={"Cache-Control": "no-store"})


@require_GET
def frontend_asset(request, path):
    candidate = (ROOT / path).resolve()
    allowed_roots = [(ROOT / name).resolve() for name in ("css", "js", "assets")]
    if not candidate.is_file() or not any(candidate != allowed and allowed in candidate.parents for allowed in allowed_roots):
        return json_error("Not found.", 404)
    content_type = mimetypes.guess_type(candidate.name)[0] or "application/octet-stream"
    response = FileResponse(candidate.open("rb"), content_type=content_type)
    response["Cache-Control"] = "public, max-age=300"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def throttle_tryon(request):
    ip = request.META.get("REMOTE_ADDR", "unknown")
    hour = int(time.time() // 3600)
    key = f"tryon-rate:{hashlib.sha256(ip.encode()).hexdigest()}:{hour}"
    if not cache.add(key, 1, timeout=7200):
        try:
            count = cache.incr(key)
        except ValueError:
            cache.set(key, 1, timeout=7200)
            count = 1
        if count > 10:
            return False
    return True


def validate_image(upload, max_bytes, label):
    if not upload or upload.size <= 0 or upload.size > max_bytes:
        raise ValidationError({"photo": [f"{label} must be smaller than {max_bytes // (1024 * 1024)} MB."]})
    try:
        upload.seek(0)
        with Image.open(upload) as image:
            if image.format not in {"JPEG", "PNG", "WEBP"}:
                raise ValidationError({"photo": [f"{label} must be a JPG, PNG, or WebP image."]})
            image_format = image.format
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise ValidationError({"photo": [f"{label} dimensions are too large."]})
            image.verify()
        upload.seek(0)
        return image_format
    except ValidationError:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise ValidationError({"photo": [f"{label} could not be read as a valid image."]})


def product_file_for(thumb):
    relative = Path(thumb)
    if relative.is_absolute() or ".." in relative.parts:
        return None
    product_path = (ROOT / relative).resolve()
    try:
        product_path.relative_to(PRODUCTS_DIR)
    except ValueError:
        return None
    if not product_path.is_file() or product_path.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
        return None
    return product_path


def tryoncloud_error(response):
    try:
        payload = response.json()
    except ValueError:
        payload = {}
    code = str(payload.get("code", "")) if isinstance(payload, dict) else ""
    print(f"TryOnCloud returned HTTP {response.status_code} (code: {code or 'unknown'}).")
    if response.status_code in {401, 403}:
        return "TryOnCloud rejected the API key. Check TRYONCLOUD_API_KEY in .env and restart Django."
    if response.status_code == 402:
        return "TryOnCloud credits are unavailable or this API key reached its credit limit. Check your TryOnCloud dashboard."
    if response.status_code == 413:
        return "The selected images are too large for TryOnCloud. Choose smaller images and try again."
    if response.status_code == 422:
        return "TryOnCloud could not generate this preview. Try a clear, full-body photo and another product image."
    if response.status_code == 429:
        return "TryOnCloud is receiving too many requests. Wait a moment and try again."
    if response.status_code >= 500:
        return "TryOnCloud is temporarily unavailable. Wait a moment and try again."
    return "TryOnCloud could not process this preview. Check the Django terminal for its request ID."


def generate_tryoncloud_result(photo, product_file, product_path, photo_format, product_format, idempotency_key):
    token = os.environ.get("TRYONCLOUD_API_KEY", "").strip()
    photo.seek(0)
    product_file.seek(0)
    response = requests.post(
        TRYONCLOUD_GENERATE_URL,
        headers={"X-API-KEY": token, "Idempotency-Key": idempotency_key},
        files={
            "person_image": (Path(photo.name).name, photo, Image.MIME.get(photo_format, "image/jpeg")),
            "garment_image": (product_path.name, product_file, Image.MIME.get(product_format, "image/png")),
        },
        timeout=(10, 120),
    )
    if not response.ok:
        request_id = response.headers.get("X-Request-Id", "unavailable")
        raise RuntimeError(f"{tryoncloud_error(response)} (request ID: {request_id})")
    if len(response.content) > MAX_RESULT_BYTES:
        raise RuntimeError("TryOnCloud returned an image that is too large to display.")
    content_type = response.headers.get("Content-Type", "").split(";", 1)[0].lower()
    if content_type != "image/png":
        raise RuntimeError("TryOnCloud returned an unsupported image format.")
    try:
        with Image.open(BytesIO(response.content)) as image:
            if image.format != "PNG" or image.width * image.height > MAX_IMAGE_PIXELS:
                raise RuntimeError("TryOnCloud returned an invalid or oversized image.")
            image.verify()
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise RuntimeError("TryOnCloud returned an invalid result image.")
    return response.content


def check_tryoncloud_credits(required):
    token = os.environ.get("TRYONCLOUD_API_KEY", "").strip()
    response = requests.get(
        "https://www.tryoncloud.com/api/v1/credits",
        headers={"X-API-KEY": token},
        timeout=(10, 20),
    )
    if not response.ok:
        raise RuntimeError(tryoncloud_error(response))
    try:
        remaining = int(response.json().get("credits_remaining", -1))
    except (TypeError, ValueError, AttributeError):
        raise RuntimeError("TryOnCloud did not return a valid credit balance. Please retry.")
    if remaining < required:
        raise RuntimeError(
            f"Your TryOnCloud account has {remaining} credits available, but this selection needs {required}. Select fewer items or add credits."
        )


def token_hash(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def get_owned_job(request, job_id):
    job = get_object_or_404(TryOnJob, pk=job_id)
    token = request.COOKIES.get(OWNER_COOKIE, "")
    if not token or not hmac.compare_digest(job.owner_token_hash, token_hash(token)):
        return None
    return job


def clear_expired_result_images():
    return TryOnJob.objects.filter(
        expires_at__lte=timezone.now(), result_image__isnull=False
    ).update(result_image=None)


@require_POST
def create_try_on(request):
    if not os.environ.get("TRYONCLOUD_API_KEY", "").strip():
        return json_error("TryOnCloud is not configured. Add TRYONCLOUD_API_KEY to .env, then restart Django.", 503)
    if not throttle_tryon(request):
        return json_error("Please wait before starting another try-on.", 429)
    clear_expired_result_images()

    request_data = request.POST.copy()
    request_data["photo"] = request.FILES.get("photo")
    serializer = TryOnRequestSerializer(data=request_data)
    if not serializer.is_valid():
        messages = [str(message) for field_errors in serializer.errors.values() for message in field_errors]
        return json_error(" ".join(messages) or "Check the uploaded photo and selected product.", 400)
    data = serializer.validated_data
    photo = data["photo"]
    try:
        photo_format = validate_image(photo, MAX_PHOTO_BYTES, "Your photo")
        product_items = []
        for piece_id, thumb, name in zip(data["pieceIds"], data["pieceThumbs"], data["pieceNames"]):
            product_path = product_file_for(thumb)
            if not product_path:
                return json_error("One of the selected product images is not available.", 400)
            with product_path.open("rb") as product_file:
                try:
                    with Image.open(product_file) as image:
                        if image.format not in {"JPEG", "PNG", "WEBP"}:
                            return json_error("A selected product image format is not supported.", 400)
                        product_format = image.format
                except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
                    return json_error("A selected product image could not be read.", 400)
            product_items.append((piece_id, name, product_path, product_format))

        if len(product_items) > 1:
            check_tryoncloud_credits(len(product_items))

        idempotency_key = str(uuid.uuid4())
        person_file = photo
        person_format = photo_format
        result_image = b""
        for index, (_, _, product_path, product_format) in enumerate(product_items):
            with product_path.open("rb") as product_file:
                result_image = generate_tryoncloud_result(
                    person_file,
                    product_file,
                    product_path,
                    person_format,
                    product_format,
                    f"{idempotency_key}-{index + 1}",
                )
            if index + 1 < len(product_items):
                person_file = ContentFile(result_image, name=f"try-on-step-{index + 1}.png")
                person_format = "PNG"

        owner_token = request.COOKIES.get(OWNER_COOKIE) or secrets.token_urlsafe(32)
        job = TryOnJob.objects.create(
            prediction_id=idempotency_key,
            look_id=data["lookId"],
            piece_id=",".join(piece_id for piece_id, _, _, _ in product_items)[:80],
            product_name=" + ".join(name for _, name, _, _ in product_items)[:180],
            status=TryOnJob.Status.COMPLETED,
            result_image=result_image,
            owner_token_hash=token_hash(owner_token),
            expires_at=timezone.now() + timedelta(hours=1),
        )
        response = JsonResponse({"jobId": str(job.id)}, status=202, headers={"Cache-Control": "no-store"})
        response.set_cookie(
            OWNER_COOKIE,
            owner_token,
            max_age=60 * 60 * 24 * 30,
            httponly=True,
            secure=request.is_secure(),
            samesite="Strict",
            path="/api/try-on",
        )
        return response
    except ValidationError as error:
        return JsonResponse({"error": error.detail}, status=400, headers={"Cache-Control": "no-store"})
    except requests.RequestException as error:
        print(f"TryOnCloud request failed: {error.__class__.__name__}")
        return json_error("Could not connect to TryOnCloud or the request timed out. Please try again.", 502)
    except RuntimeError as error:
        if "job" in locals() and job.pk:
            job.delete()
        return json_error(str(error), 502)
    except Exception as error:
        if "job" in locals() and job.pk:
            job.delete()
        print(f"Try-on request failed: {error.__class__.__name__}")
        return json_error("The try-on request could not be completed. Check the Django terminal and try again.", 500)


@require_GET
def try_on_status(request, job_id):
    job = get_owned_job(request, job_id)
    if not job:
        return json_error("This try-on session was not found or has expired. Start a new preview.", 404)
    if job.expires_at <= timezone.now():
        if job.result_image is not None:
            job.result_image = None
            job.save(update_fields=["result_image", "updated_at"])
        return json_error("This result has expired. Start a new preview.", 410)
    if job.status == TryOnJob.Status.PROCESSING:
        return JsonResponse({
            "status": "FAILED",
            "error": "This try-on used the previous provider. Start a new preview.",
        }, headers={"Cache-Control": "no-store"})
    return JsonResponse({"status": job.status}, headers={"Cache-Control": "no-store"})


def serve_try_on_result(request, job_id, download=False):
    job = get_owned_job(request, job_id)
    if not job or job.status != TryOnJob.Status.COMPLETED or job.result_image is None:
        return json_error("The try-on result is not available.", 404)
    if job.expires_at <= timezone.now():
        job.result_image = None
        job.save(update_fields=["result_image", "updated_at"])
        return json_error("This result has expired. Start a new preview.", 410)
    result = HttpResponse(bytes(job.result_image), content_type="image/png")
    result["Cache-Control"] = "private, no-store"
    result["X-Content-Type-Options"] = "nosniff"
    if download:
        result["Content-Disposition"] = 'attachment; filename="drezzy-virtual-try-on.png"'
    return result


@require_GET
def try_on_image(request, job_id):
    return serve_try_on_result(request, job_id)


@require_GET
def try_on_download(request, job_id):
    return serve_try_on_result(request, job_id, download=True)


@require_http_methods(["DELETE"])
def delete_try_on(request, job_id):
    job = get_owned_job(request, job_id)
    if not job:
        return json_error("This try-on session was not found.", 404)
    job.delete()
    response = HttpResponse(status=204)
    return response


@require_GET
def try_on_history(request):
    token = request.COOKIES.get(OWNER_COOKIE, "")
    if not token:
        return JsonResponse({"items": []}, headers={"Cache-Control": "no-store"})
    now = timezone.now()
    clear_expired_result_images()
    jobs = TryOnJob.objects.filter(owner_token_hash=token_hash(token))[:20]
    items = [{
        "jobId": str(job.id),
        "productName": job.product_name,
        "status": "EXPIRED" if job.expires_at <= now else job.status,
        "createdAt": job.created_at.isoformat(),
    } for job in jobs]
    return JsonResponse({"items": items}, headers={"Cache-Control": "no-store"})
