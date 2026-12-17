import uuid

from django.db import models


class TryOnJob(models.Model):
    class Status(models.TextChoices):
        PROCESSING = "PROCESSING", "Processing"
        COMPLETED = "COMPLETED", "Completed"
        FAILED = "FAILED", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    prediction_id = models.CharField(max_length=80, unique=True)
    look_id = models.CharField(max_length=80)
    piece_id = models.CharField(max_length=80)
    product_name = models.CharField(max_length=180)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PROCESSING)
    result_url = models.URLField(max_length=2048, blank=True)
    result_image = models.BinaryField(null=True, blank=True)
    input_file_ids = models.JSONField(default=list, blank=True)
    owner_token_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    expires_at = models.DateTimeField()

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.product_name} ({self.status})"
