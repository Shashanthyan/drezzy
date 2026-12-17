import uuid

from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="TryOnJob",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("prediction_id", models.CharField(max_length=80, unique=True)),
                ("look_id", models.CharField(max_length=80)),
                ("piece_id", models.CharField(max_length=80)),
                ("product_name", models.CharField(max_length=180)),
                ("status", models.CharField(choices=[("PROCESSING", "Processing"), ("COMPLETED", "Completed"), ("FAILED", "Failed")], default="PROCESSING", max_length=12)),
                ("result_url", models.URLField(blank=True, max_length=2048)),
                ("input_file_ids", models.JSONField(blank=True, default=list)),
                ("owner_token_hash", models.CharField(max_length=64)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("expires_at", models.DateTimeField()),
            ],
            options={"ordering": ["-created_at"]},
        ),
    ]
