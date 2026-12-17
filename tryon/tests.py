from io import BytesIO
from unittest.mock import patch
from unittest.mock import Mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from PIL import Image

from .models import TryOnJob


def mock_response(payload=None, status=200):
    response = Mock()
    response.ok = status < 400
    response.status_code = status
    response.json.return_value = payload or {}
    response.text = ""
    return response


class TryOnWorkflowTests(TestCase):
    def setUp(self):
        self.photo_bytes = BytesIO()
        Image.new("RGB", (48, 96), color=(150, 120, 95)).save(self.photo_bytes, format="JPEG")
        self.photo_bytes.seek(0)

    @patch("tryon.views.requests.get")
    @patch("tryon.views.requests.request")
    def test_upload_prediction_poll_result_download_and_delete(self, request_mock, get_mock):
        files_created = 0

        def provider_request(method, url, **kwargs):
            nonlocal files_created
            if method == "POST" and url.endswith("/files"):
                files_created += 1
                return mock_response({"id": f"file-{files_created}", "urls": {"get": f"https://api.replicate.com/v1/files/file-{files_created}"}})
            if method == "POST" and url.endswith("/models/prunaai/p-image-try-on/predictions"):
                return mock_response({"id": "prediction-1", "status": "starting"})
            if method == "GET" and url.endswith("/predictions/prediction-1"):
                return mock_response({"id": "prediction-1", "status": "succeeded", "output": ["https://replicate.delivery/example/result.png"]})
            if method == "DELETE" and "/files/file-" in url:
                return mock_response({}, status=204)
            raise AssertionError(f"Unexpected Replicate request: {method} {url}")

        request_mock.side_effect = provider_request
        image_response = Mock()
        image_response.url = "https://replicate.delivery/example/result.png"
        image_response.headers = {"Content-Type": "image/png"}
        image_response.iter_content.return_value = [b"generated-image"]
        image_response.close = Mock()
        get_mock.return_value = image_response

        with patch.dict("os.environ", {"REPLICATE_API_TOKEN": "test-token"}):
            response = self.client.post("/api/try-on", {
                "photo": SimpleUploadedFile("shopper.jpg", self.photo_bytes.getvalue(), content_type="image/jpeg"),
                "lookId": "look-01",
                "pieceId": "p-01-top",
                "pieceThumb": "assets/products/look_01_top.png",
                "pieceName": "Heather Heavy Crewneck",
                "pieceCategory": "Topwear",
            })
            self.assertEqual(response.status_code, 202)
            job_id = response.json()["jobId"]
            self.assertIn("drezzy_tryon_owner", response.cookies)

            status = self.client.get(f"/api/try-on/{job_id}")
            self.assertEqual(status.status_code, 200)
            self.assertEqual(status.json()["status"], "COMPLETED")

            image = self.client.get(f"/api/try-on/{job_id}/image")
            self.assertEqual(image.status_code, 200)
            self.assertEqual(image["Content-Type"], "image/png")

            download = self.client.get(f"/api/try-on/{job_id}/download")
            self.assertEqual(download.status_code, 200)
            self.assertIn("attachment", download["Content-Disposition"])

            history = self.client.get("/api/try-on/history")
            self.assertEqual(history.status_code, 200)
            self.assertEqual(history.json()["items"][0]["jobId"], job_id)

            deleted = self.client.delete(f"/api/try-on/{job_id}/delete")
            self.assertEqual(deleted.status_code, 204)
            self.assertFalse(TryOnJob.objects.filter(pk=job_id).exists())

        self.assertEqual(files_created, 2)
        self.assertEqual(request_mock.call_count, 6)
        self.assertEqual(get_mock.call_count, 2)

    @patch("tryon.views.requests.request")
    def test_missing_replicate_token_returns_setup_error(self, request_mock):
        with patch.dict("os.environ", {"REPLICATE_API_TOKEN": ""}):
            response = self.client.post("/api/try-on", {})
        self.assertEqual(response.status_code, 503)
        self.assertIn("REPLICATE_API_TOKEN", response.json()["error"])
        request_mock.assert_not_called()

    def test_static_asset_route_does_not_serve_env_file(self):
        response = self.client.get("/assets/../.env")
        self.assertEqual(response.status_code, 404)

    def test_tryon_post_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        blocked = client.post("/api/try-on", {})
        self.assertEqual(blocked.status_code, 403)

        client.get("/api/csrf")
        csrf_token = client.cookies["csrftoken"].value
        with patch.dict("os.environ", {"REPLICATE_API_TOKEN": ""}):
            allowed = client.post("/api/try-on", {}, HTTP_X_CSRFTOKEN=csrf_token)
        self.assertEqual(allowed.status_code, 503)
