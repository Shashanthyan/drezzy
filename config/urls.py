from django.urls import path, re_path

from tryon import views


urlpatterns = [
    path("", views.home, name="home"),
    path("api/csrf", views.csrf_cookie, name="csrf-cookie"),
    path("api/health", views.health, name="health"),
    path("api/try-on", views.create_try_on, name="create-try-on"),
    path("api/try-on/history", views.try_on_history, name="try-on-history"),
    path("api/try-on/<uuid:job_id>", views.try_on_status, name="try-on-status"),
    path("api/try-on/<uuid:job_id>/image", views.try_on_image, name="try-on-image"),
    path("api/try-on/<uuid:job_id>/download", views.try_on_download, name="try-on-download"),
    path("api/try-on/<uuid:job_id>/delete", views.delete_try_on, name="delete-try-on"),
    re_path(r"^(?P<path>(?:css|js|assets)/.+)$", views.frontend_asset, name="frontend-asset"),
]
