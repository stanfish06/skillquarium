"""Regression tests for the AI image-review failure path (issue #829).

Three skills pointed ``review_model`` at ``google/gemini-3-pro``, an id that
does not exist in the OpenRouter catalogue, so every review call 404'd.  The
error handler then turned that failure into a hard-coded score, which the
refinement loop printed as a measured quality verdict -- producing
self-contradicting output such as
``Quality meets journal threshold (7.5 >= 8.5)``.

Upstream now returns a ``ReviewResult``: a failed review has ``score=None`` and
``reviewed=False``, and a run counts as passing only when ``quality_met`` is true.

These tests lock in the two invariants that keep that class of bug out:

1. the configured review model is not a known-dead id, and
2. a review that fails is never reported as a passing verdict.

The second invariant is checked for every skill, including ones whose model id
was already correct -- there the fabricated-verdict bug was latent, waiting for
any transient API error.
"""

import contextlib
import importlib.util
import inspect
import io
import sys
import tempfile
import types
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]


def install_requests_stub():
    """Stand in for `requests` when it is not installed.

    The skill scripts ``sys.exit(1)`` at import time if ``requests`` is missing.
    Nothing here reaches the network -- ``_make_request`` is always replaced --
    so a stub keeps the tests runnable on a bare python3.
    """
    try:
        import requests  # noqa: F401
    except ImportError:
        pass
    else:
        return

    exceptions = types.ModuleType("requests.exceptions")

    class RequestException(Exception):
        pass

    class Timeout(RequestException):
        pass

    exceptions.RequestException = RequestException
    exceptions.Timeout = Timeout

    stub = types.ModuleType("requests")
    stub.exceptions = exceptions

    def post(*_args, **_kwargs):
        raise RequestException("requests is stubbed; tests must not call the network")

    stub.post = post
    sys.modules["requests"] = stub
    sys.modules["requests.exceptions"] = exceptions


install_requests_stub()

# Model ids known not to exist in the OpenRouter catalogue.
DEAD_MODEL_IDS = {"google/gemini-3-pro"}

# (skill directory, script filename, generator class name)
TARGETS = [
    ("scientific-slides", "generate_slide_image_ai.py", "SlideImageGenerator"),
    ("scientific-slides", "generate_schematic_ai.py", "ScientificSchematicGenerator"),
    ("scientific-schematics", "generate_schematic_ai.py", "ScientificSchematicGenerator"),
    ("infographics", "generate_infographic_ai.py", "InfographicGenerator"),
]


def load_skill_module(skill, script):
    """Import a skill script under a name unique to its skill and file.

    Two skills ship a script with the same name, so the module name is
    namespaced to keep them from clobbering each other in sys.modules.
    """
    path = REPO_ROOT / "skills" / skill / "scripts" / script
    mod_name = f"skillvault_test_{skill}_{path.stem}".replace("-", "_")
    spec = importlib.util.spec_from_file_location(mod_name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    sys.modules[mod_name] = module
    spec.loader.exec_module(module)
    return module


def make_generator(module, class_name, response=None):
    """Build a generator whose review call fails, or returns ``response``."""
    generator = getattr(module, class_name)(api_key="test-key-never-used")

    def boom(*args, **kwargs):
        raise RuntimeError("simulated OpenRouter outage")

    # Fail at the API boundary; skip real image I/O.
    generator._make_request = boom if response is None else (lambda *a, **k: response)
    generator._image_to_base64 = lambda *a, **k: "data:image/png;base64,AAAA"
    return generator


def call_review(generator):
    """Invoke review_image, supplying whatever required args this skill takes."""
    supplied = {
        "image_path": "unused.png",
        "original_prompt": "a test prompt",
        "iteration": 1,
        "infographic_type": None,
    }
    sig = inspect.signature(generator.review_image)
    kwargs = {
        name: supplied[name]
        for name, p in sig.parameters.items()
        if p.default is inspect.Parameter.empty and name in supplied
    }
    return generator.review_image(**kwargs)


def run_generation(generator, output_path):
    """Run the full generate/review loop with image generation stubbed out."""
    generator.generate_image = lambda *a, **k: b"not a real image"
    run = getattr(generator, "generate_slide", None) or generator.generate_iterative
    return run("a test prompt", str(output_path))


class ReviewModelIdTests(unittest.TestCase):
    def test_review_model_is_not_a_dead_id(self):
        for skill, script, cls in TARGETS:
            with self.subTest(skill=skill):
                module = load_skill_module(skill, script)
                generator = getattr(module, cls)(api_key="test-key-never-used")
                self.assertNotIn(
                    generator.review_model,
                    DEAD_MODEL_IDS,
                    f"{skill} reviews with a model id that does not exist, so "
                    f"every review call fails",
                )


class FailedReviewIsNotAPassTests(unittest.TestCase):
    # None makes the API call raise; an empty list is a 200 carrying no verdict.
    FAILURES = {"request raises": None, "no choices": {"choices": []}}

    def each_failure(self):
        for skill, script, cls in TARGETS:
            for failure, response in self.FAILURES.items():
                module = load_skill_module(skill, script)
                yield f"{skill}/{script}: {failure}", make_generator(module, cls, response)

    def test_failed_review_has_no_score(self):
        for label, generator in self.each_failure():
            with self.subTest(label):
                review = call_review(generator)
                self.assertIsNone(review.score, "invented a score for a review that never ran")
                self.assertFalse(review.reviewed, "reported a failed review as completed")
                self.assertTrue(review.error, "hid the reason the review failed")

    def test_failed_review_never_meets_quality(self):
        for label, generator in self.each_failure():
            with self.subTest(label), tempfile.TemporaryDirectory() as tmp:
                with contextlib.redirect_stdout(io.StringIO()) as out:
                    results = run_generation(generator, Path(tmp) / "image.png")
                self.assertTrue(results["iterations"], "the generation loop did not run")
                self.assertFalse(results["quality_met"], "counted an unreviewed image as a pass")
                self.assertFalse(results["final_reviewed"])
                self.assertIsNone(results["final_score"])
                self.assertNotIn("Quality meets", out.getvalue())


if __name__ == "__main__":
    unittest.main()
