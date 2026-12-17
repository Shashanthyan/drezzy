from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from tryon.models import TryOnJob


class Command(BaseCommand):
    help = "Remove expired virtual try-on history records."

    def handle(self, *args, **options):
        now = timezone.now()
        cleared = TryOnJob.objects.filter(expires_at__lte=now, result_image__isnull=False).update(result_image=None)
        cutoff = now - timedelta(days=30)
        deleted, _ = TryOnJob.objects.filter(created_at__lt=cutoff).delete()
        self.stdout.write(self.style.SUCCESS(
            f"Cleared {cleared} expired result image(s) and removed {deleted} old try-on record(s)."
        ))
