"""Small requests client shared by the Open Notebook examples (v1.16.0)."""

import os
from urllib.parse import quote

import requests


def api_url():
    """Accept the backend origin or an origin already ending in /api."""
    base = os.getenv("OPEN_NOTEBOOK_URL", "http://localhost:5055").rstrip("/")
    return base if base.endswith("/api") else base + "/api"


def backend_origin():
    """Backend origin without /api; FastAPI serves /openapi.json there."""
    return api_url()[: -len("/api")]


def record_path(record_id):
    """Encode a server-returned record ID as one URL path segment."""
    return quote(str(record_id), safe="")


def request(method, path, **kwargs):
    """Send an authenticated request; fail before decoding a non-success response."""
    return _send(method, api_url() + path, **kwargs)


def _send(method, url, **kwargs):
    headers = dict(kwargs.pop("headers", {}))
    password = os.getenv("OPEN_NOTEBOOK_PASSWORD")
    if password:
        # Since v1.15.0 the server compares the password's UTF-8 bytes. http.client
        # encodes str header values as Latin-1, so map those bytes 1:1 into a str
        # (ASCII passwords are unchanged).
        token = password.encode("utf-8").decode("latin-1")
        headers["Authorization"] = f"Bearer {token}"
    kwargs.setdefault("timeout", (10, 300))
    # A redirect is not expected for these exact routes. Do not forward a secret
    # or a mutation body to a different path/deployment implicitly.
    response = requests.request(
        method, url, headers=headers, allow_redirects=False, **kwargs
    )
    try:
        response.raise_for_status()
    except requests.HTTPError:
        response.close()
        raise
    if 300 <= response.status_code < 400:
        response.close()
        raise requests.HTTPError("Unexpected Open Notebook redirect", response=response)
    return response


def request_json(method, path, **kwargs):
    with request(method, path, **kwargs) as response:
        return response.json()


def openapi_schema():
    """Return the deployed server's OpenAPI document (auth-exempt upstream)."""
    with _send("GET", backend_origin() + "/openapi.json") as response:
        return response.json()
