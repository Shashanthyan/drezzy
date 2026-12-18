# Drezzy virtual try-on

The storefront keeps its current HTML, CSS, and JavaScript flow. Django serves the site and API. Pillow validates the uploaded person photo and local product image. TryOnCloud generates the preview; the server keeps the generated PNG in the local database for up to one hour so the comparison, download, and delete controls work. The uploaded person photo is sent to TryOnCloud and is not saved by this website.

## Configure and run on Windows

1. Create a TryOnCloud API key from [the developer portal](https://platform.tryoncloud.com/). The provider currently advertises 10 free try-ons on signup; later generations use credits.
2. Copy `.env.example` to `.env` if needed, then set `TRYONCLOUD_API_KEY` to your real key. Keep the key in `.env`; do not put it in `.env.example`, browser JavaScript, or chat.
3. In a PowerShell terminal opened in `D:\website\drezzy`, run:

   ```powershell
   .\.venv\Scripts\python.exe manage.py migrate
   .\.venv\Scripts\python.exe manage.py check
   .\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8001
   ```

4. Keep the terminal open and browse to <http://127.0.0.1:8001/>. Restart Django after changing `.env` so the server reads the new key. Do not use Python's `http.server` or a static preview; those do not run the API.

For a deployed site, add `TRYONCLOUD_API_KEY` as a secret environment variable in the hosting service's settings, then redeploy or restart the Django service. The local `.env` file is ignored by Git and is not copied to the deployed site. Do not commit a provider key.

## Provider and request flow

The Django backend sends the person photo and selected garment image as multipart files to TryOnCloud's `POST /api/v1/generate` endpoint. The API accepts one garment per request. When shoppers select multiple outfit pieces, Django applies them in outfit order, using each generated image as the person image for the next request. It checks the available balance before starting a multi-piece preview. Each successful garment application uses one credit, so selecting three pieces can use three credits. The final PNG is stored as a completed try-on record and the existing page polls that record before showing the result. Each provider request has its own idempotency key. See the [TryOnCloud API reference](https://www.tryoncloud.com/docs/generate) and [credits endpoint](https://www.tryoncloud.com/docs/credits) for current request limits and billing behavior.

TryOnCloud documents 10 free try-ons on signup and a mock mode that returns the input photo without generating a result. Successful generations use one credit. The provider's pricing can change; check the live pricing page before real use.

## Privacy and cleanup

The person photo is sent to TryOnCloud for processing. The provider says results are not stored there by default. This website does not persist the uploaded person photo. The generated result is stored in the local database, protected by the browser's private session cookie, for one hour; **Delete my photo and result** removes it immediately. Expired result images are cleared on the next try-on/history request, or with:

```powershell
.\.venv\Scripts\python.exe manage.py cleanup_tryons
```

The cleanup command also removes history rows older than 30 days. For PostgreSQL instead of the default local SQLite database, fill in `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, and `POSTGRES_PORT` in `.env`, then run migrations.
