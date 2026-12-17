from django.contrib import admin

from .models import TryOnJob


@admin.register(TryOnJob)
class TryOnJobAdmin(admin.ModelAdmin):
    list_display = ("id", "product_name", "status", "created_at", "expires_at")
    list_filter = ("status", "created_at")
    search_fields = ("product_name", "look_id", "piece_id", "prediction_id")
    readonly_fields = ("id", "prediction_id", "owner_token_hash", "result_url", "created_at", "updated_at")
