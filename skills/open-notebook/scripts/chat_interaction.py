"""Context-aware chat and search helpers for Open Notebook v1.16.0.

Requires requests. CLI lists a notebook's chat sessions; AI calls are explicit
Python function calls. Set OPEN_NOTEBOOK_URL and optional OPEN_NOTEBOOK_PASSWORD.
"""

import argparse
import json

from _common import openapi_schema, record_path, request_json

MAX_SCOPE_NOTEBOOKS = 50


def create_chat_session(notebook_id, title, model_override=None):
    payload = {"notebook_id": notebook_id, "title": title}
    if model_override:
        payload["model_override"] = model_override
    return request_json("POST", "/chat/sessions", json=payload)


def list_chat_sessions(notebook_id):
    return request_json("GET", "/chat/sessions", params={"notebook_id": notebook_id})


def build_context(notebook_id, source_ids=None, note_ids=None):
    """Build explicit full-text context from selected IDs.

    None/None requests upstream's default short context for all notebook items.
    Empty lists select no items. Check returned IDs/content: upstream can skip
    unavailable records without failing the whole request.
    """
    config = {}
    if source_ids is not None or note_ids is not None:
        config = {
            "sources": {sid: "full content" for sid in source_ids or []},
            "notes": {nid: "full content" for nid in note_ids or []},
        }
    return request_json("POST", "/chat/context", json={
        "notebook_id": notebook_id, "context_config": config,
    })


def send_chat_message(session_id, message, context, model_override=None):
    """Send the built context dict (not the wrapper and not include_* flags)."""
    if not isinstance(context, dict) or not {"sources", "notes"}.issubset(context):
        raise ValueError("Pass build_context(...)[\"context\"] with sources and notes")
    payload = {"session_id": session_id, "message": message, "context": context}
    if model_override:
        payload["model_override"] = model_override
    result = request_json("POST", "/chat/execute", json=payload)
    for msg in reversed(result["messages"]):
        if msg["type"] == "ai":
            print(msg["content"])
            break
    return result


def get_session_history(session_id):
    return request_json("GET", f"/chat/sessions/{record_path(session_id)}")


def notebook_scope(notebook_ids):
    """Validate a Search/Ask notebook scope; return unique IDs in order.

    An empty list is rejected: the server would treat it as a global search.
    Omit the argument (None) to search the whole knowledge base deliberately.
    """
    if isinstance(notebook_ids, str) or not isinstance(notebook_ids, (list, tuple)):
        raise ValueError("notebook_ids must be a list of notebook IDs")
    scope = []
    for nb_id in notebook_ids:
        if not isinstance(nb_id, str) or not nb_id.startswith("notebook:") \
                or nb_id == "notebook:":
            raise ValueError(f"Not a notebook ID: {nb_id!r}")
        if nb_id not in scope:
            scope.append(nb_id)
    if not scope:
        raise ValueError("Empty notebook scope would search globally; pass None instead")
    if len(scope) > MAX_SCOPE_NOTEBOOKS:
        raise ValueError(f"At most {MAX_SCOPE_NOTEBOOKS} notebooks per request")
    return scope


def _request_properties(schema, path):
    """Property names of a route's JSON request body in an OpenAPI document."""
    body = schema["paths"][path]["post"]["requestBody"]["content"]["application/json"]
    node = body["schema"]
    if len(node.get("allOf", [])) == 1:
        node = node["allOf"][0]
    ref = node.get("$ref", "")
    if ref.startswith("#/components/schemas/"):
        node = schema["components"]["schemas"][ref.rsplit("/", 1)[1]]
    return set(node.get("properties", {}))


def require_notebook_scope_support(route="/api/search"):
    """Raise unless the deployed server documents notebook scope on a route.

    v1.14.0 and older silently ignore notebook_ids and search globally.
    """
    try:
        properties = _request_properties(openapi_schema(), route)
    except (KeyError, TypeError, AttributeError) as exc:
        raise RuntimeError(f"Cannot read {route} request schema from /openapi.json") from exc
    if "notebook_ids" not in properties:
        raise RuntimeError(f"Server ignores notebook scope on {route}; upgrade to v1.15.0+")


def search_knowledge_base(query, search_type="vector", limit=5, minimum_score=0.2,
                          notebook_ids=None):
    """Search globally, or within notebook_ids on servers that support scope."""
    if search_type not in {"text", "vector"}:
        raise ValueError("search_type must be text or vector")
    if not 1 <= limit <= 1000 or not 0 <= minimum_score <= 1:
        raise ValueError("limit must be 1..1000 and minimum_score must be 0..1")
    payload = {
        "query": query, "type": search_type, "limit": limit,
        "search_sources": True, "search_notes": True, "minimum_score": minimum_score,
    }
    if notebook_ids is not None:
        payload["notebook_ids"] = notebook_scope(notebook_ids)
        require_notebook_scope_support("/api/search")
    return request_json("POST", "/search", json=payload)


def ask_question(question, strategy_model, answer_model, final_answer_model,
                 notebook_ids=None):
    """Use registered model record IDs for all three required Ask stages."""
    payload = {
        "question": question, "strategy_model": strategy_model,
        "answer_model": answer_model, "final_answer_model": final_answer_model,
    }
    if notebook_ids is not None:
        payload["notebook_ids"] = notebook_scope(notebook_ids)
        require_notebook_scope_support("/api/search/ask/simple")
    return request_json("POST", "/search/ask/simple", json=payload)


def delete_chat_session(session_id):
    return request_json("DELETE", f"/chat/sessions/{record_path(session_id)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("notebook_id")
    args = parser.parse_args()
    print(json.dumps(list_chat_sessions(args.notebook_id), indent=2))


if __name__ == "__main__":
    main()
