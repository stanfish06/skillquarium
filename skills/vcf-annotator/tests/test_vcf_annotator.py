"""
Tests for ClawBio VCF Annotator skill.
Run with: pytest skills/vcf-annotator/tests/test_vcf_annotator.py -v
"""

import csv
import json
import sys
import tempfile
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))
from vcf_annotator import (
    DEMO_ANNOTATIONS,
    IMPACT_RANK,
    generate_report,
    parse_vcf,
)

# ── Demo VCF fixture ───────────────────────────────────────────────────────────

SAMPLE_VCF = """##fileformat=VCFv4.2
##reference=GRCh38
#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO
17\t43044295\trs80357382\tG\tA\t.\tPASS\t.
13\t32316461\trs80359550\tC\tT\t.\tPASS\t.
chr7\t117548628\t.\tCTTT\tC\t.\tPASS\t.
"""


@pytest.fixture
def sample_vcf(tmp_path):
    p = tmp_path / "sample.vcf"
    p.write_text(SAMPLE_VCF)
    return p


# ── VCF parser tests ───────────────────────────────────────────────────────────

class TestParseVCF:
    def test_returns_list(self, sample_vcf):
        variants = parse_vcf(sample_vcf)
        assert isinstance(variants, list)

    def test_correct_count(self, sample_vcf):
        variants = parse_vcf(sample_vcf)
        assert len(variants) == 3

    def test_required_fields_present(self, sample_vcf):
        variants = parse_vcf(sample_vcf)
        for v in variants:
            assert "chrom" in v
            assert "pos" in v
            assert "ref" in v
            assert "alt" in v

    def test_chr_prefix_stripped(self, sample_vcf):
        variants = parse_vcf(sample_vcf)
        for v in variants:
            assert not v["chrom"].startswith("chr")

    def test_dot_id_becomes_empty(self, sample_vcf):
        variants = parse_vcf(sample_vcf)
        # Third variant has no rsID
        assert variants[2]["id"] == ""

    def test_rsid_preserved(self, sample_vcf):
        variants = parse_vcf(sample_vcf)
        assert variants[0]["id"] == "rs80357382"

    def test_skips_header_lines(self, sample_vcf):
        variants = parse_vcf(sample_vcf)
        # Should not include any header lines
        for v in variants:
            assert not v["chrom"].startswith("#")

    def test_empty_vcf_returns_empty_list(self, tmp_path):
        empty = tmp_path / "empty.vcf"
        empty.write_text("##fileformat=VCFv4.2\n#CHROM\tPOS\tID\tREF\tALT\n")
        variants = parse_vcf(empty)
        assert variants == []


# ── Impact ranking tests ───────────────────────────────────────────────────────

class TestImpactRank:
    def test_high_ranks_first(self):
        assert IMPACT_RANK["HIGH"] < IMPACT_RANK["MODERATE"]

    def test_moderate_before_low(self):
        assert IMPACT_RANK["MODERATE"] < IMPACT_RANK["LOW"]

    def test_low_before_modifier(self):
        assert IMPACT_RANK["LOW"] < IMPACT_RANK["MODIFIER"]

    def test_unknown_ranks_last(self):
        assert IMPACT_RANK["UNKNOWN"] >= IMPACT_RANK["MODIFIER"]


# ── Report generation tests ────────────────────────────────────────────────────

class TestGenerateReport:
    def test_creates_report_md(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            assert (out / "report.md").exists()

    def test_creates_results_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            assert (out / "results.json").exists()

    def test_creates_csv_table(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            assert (out / "tables" / "variants.csv").exists()

    def test_creates_reproducibility_bundle(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            assert (out / "reproducibility" / "commands.sh").exists()
            assert (out / "reproducibility" / "environment.yml").exists()
            assert (out / "reproducibility" / "checksums.sha256").exists()

    def test_results_json_is_valid(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            data = json.loads((out / "results.json").read_text())
            assert isinstance(data, list)
            assert len(data) == len(DEMO_ANNOTATIONS)

    def test_report_contains_gene_names(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            text = (out / "report.md").read_text()
            assert "BRCA1" in text
            assert "BRCA2" in text
            assert "CFTR" in text

    def test_report_contains_disclaimer(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            text = (out / "report.md").read_text()
            assert "research tool" in text.lower()

    def test_report_shows_impact_counts(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            text = (out / "report.md").read_text()
            assert "HIGH impact" in text

    def test_csv_has_correct_headers(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            with open(out / "tables" / "variants.csv") as f:
                reader = csv.DictReader(f)
                headers = reader.fieldnames
            assert "gene" in headers
            assert "impact" in headers
            assert "clinvar_significance" in headers
            assert "gnomad_af" in headers

    def test_checksums_file_not_empty(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report(DEMO_ANNOTATIONS, out)
            text = (out / "reproducibility" / "checksums.sha256").read_text()
            assert len(text.strip()) > 0

    def test_empty_variants_does_not_crash(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp)
            generate_report([], out)
            assert (out / "report.md").exists()


# ── Demo data integrity tests ──────────────────────────────────────────────────

class TestDemoData:
    def test_demo_has_required_fields(self):
        required = [
            "chrom", "pos", "ref", "alt", "gene", "consequence",
            "impact", "clinvar_significance", "gnomad_af",
        ]
        for v in DEMO_ANNOTATIONS:
            for field in required:
                assert field in v, f"Demo variant missing: {field}"

    def test_demo_impacts_are_valid(self):
        valid = {"HIGH", "MODERATE", "LOW", "MODIFIER", "UNKNOWN"}
        for v in DEMO_ANNOTATIONS:
            assert v["impact"] in valid

    def test_demo_contains_high_impact(self):
        highs = [v for v in DEMO_ANNOTATIONS if v["impact"] == "HIGH"]
        assert len(highs) >= 1

    def test_demo_gnomad_af_is_numeric_or_none(self):
        for v in DEMO_ANNOTATIONS:
            af = v.get("gnomad_af")
            assert af is None or isinstance(af, float)

    def test_demo_sorted_by_impact(self):
        impacts = [v["impact"] for v in DEMO_ANNOTATIONS]
        ranks   = [IMPACT_RANK.get(i, 5) for i in impacts]
        assert ranks == sorted(ranks)


# ── ClinVar ESearch → ESummary tests (recorded NCBI E-utilities shapes) ────────

import vcf_annotator as va


def _record(uid, accession, spdis, description, review, traits):
    return {
        "uid": uid,
        "accession": accession,
        "variation_set": [{"canonical_spdi": s} for s in spdis],
        "germline_classification": {
            "description": description,
            "review_status": review,
            "trait_set": [{"trait_name": t} for t in traits],
        },
    }


# Trimmed from live esummary.fcgi?db=clinvar responses, 2026-12-07.
RS80357382 = {
    "uids": ["867340", "867339", "17693"],
    "867340": _record("867340", "VCV000867340", ["NC_000017.11:43106456:T:A"],
                      "Likely pathogenic", "criteria provided, single submitter",
                      ["Hereditary cancer-predisposing syndrome"]),
    "867339": _record("867339", "VCV000867339", ["NC_000017.11:43106456:T:G"],
                      "Conflicting classifications of pathogenicity",
                      "criteria provided, conflicting classifications",
                      ["Hereditary cancer-predisposing syndrome", "not provided"]),
    "17693": _record("17693", "VCV000017693", ["NC_000017.11:43106456:T:C"],
                     "Pathogenic", "reviewed by expert panel",
                     ["Breast-ovarian cancer, familial, susceptibility to, 1"]),
}
RS113993960 = {
    "uids": ["634837", "7105"],
    "634837": _record("634837", "VCV000634837",
                      ["NC_000007.14:117559590:TCTT:T", "NC_000007.14:117610609:T:C"],
                      "Pathogenic", "reviewed by expert panel", ["Cystic fibrosis"]),
    "7105": _record("7105", "VCV000007105", ["NC_000007.14:117559590:TCTT:T"],
                    "Pathogenic", "practice guideline", ["Cystic fibrosis"]),
}


@pytest.fixture
def fake_eutils(monkeypatch):
    calls = []

    def install(summaries, count=None):
        def fake(url, params):
            calls.append((url, dict(params)))
            if url == va.CLINVAR_API_URL:
                ids = list(summaries.get("uids", []))
                return {"esearchresult": {"count": str(count if count is not None else len(ids)),
                                          "idlist": ids}}
            assert url == va.CLINVAR_ESUMMARY_URL
            assert params["id"] == ",".join(summaries["uids"])
            return {"result": summaries}
        monkeypatch.setattr(va, "_eutils_json", fake)
        return calls
    return install


class TestClinVarLookup:
    def test_esearch_then_esummary(self, fake_eutils):
        calls = fake_eutils(RS80357382)
        va.lookup_clinvar("rs80357382", "17", "43106457", "T", "C")
        assert [c[0] for c in calls] == [va.CLINVAR_API_URL, va.CLINVAR_ESUMMARY_URL]

    @pytest.mark.parametrize("alt,significance,accession", [
        ("C", "Pathogenic", "VCV000017693"),
        ("A", "Likely pathogenic", "VCV000867340"),
        ("G", "Conflicting classifications of pathogenicity", "VCV000867339"),
    ])
    def test_reports_the_vcf_alleles_own_classification(self, fake_eutils, alt, significance, accession):
        fake_eutils(RS80357382)
        r = va.lookup_clinvar("rs80357382", "chr17", "43106457", "T", alt)
        assert r["clinvar_significance"] == significance
        assert r["clinvar_accession"] == accession
        assert r["clinvar_significance"] != "Found in ClinVar"

    def test_condition_and_review_status_populated(self, fake_eutils):
        fake_eutils(RS80357382)
        r = va.lookup_clinvar("rs80357382", "17", "43106457", "T", "C")
        assert r["clinvar_condition"] == "Breast-ovarian cancer, familial, susceptibility to, 1"
        assert r["clinvar_review_status"] == "reviewed by expert panel"

    def test_allele_absent_from_clinvar(self, fake_eutils):
        fake_eutils(RS80357382)
        r = va.lookup_clinvar("rs80357382", "17", "43106457", "T", "TT")
        assert r["clinvar_significance"] == "No ClinVar record for this allele"
        assert r["clinvar_condition"] == ""

    def test_left_aligned_vcf_deletion_matches_spdi_and_skips_haplotype(self, fake_eutils):
        fake_eutils(RS113993960)
        # gnomAD/VCF form of CFTR F508del: 7-117559590-ATCT-A
        r = va.lookup_clinvar("rs113993960", "7", "117559590", "ATCT", "A")
        assert r["clinvar_accession"] == "VCV000007105"
        assert r["clinvar_review_status"] == "practice guideline"

    def test_no_rsid_is_not_queried(self, fake_eutils):
        calls = fake_eutils(RS80357382)
        r = va.lookup_clinvar("", "17", "43106457", "T", "C")
        assert r["clinvar_significance"] == "Not queried (no rsID)"
        assert calls == []

    def test_no_esearch_hit(self, fake_eutils):
        fake_eutils({"uids": []})
        assert va.lookup_clinvar("rs1", "1", "1", "A", "G")["clinvar_significance"] == "Not found"

    def test_truncated_search_is_not_reported_as_absent(self, fake_eutils):
        fake_eutils(RS80357382, count=999)
        r = va.lookup_clinvar("rs80357382", "17", "43106457", "T", "TT")
        assert r["clinvar_significance"].startswith("Not determined")

    @pytest.mark.parametrize("alt", ["A,C", ".", "*", "<DEL>", ""])
    def test_uncomparable_alt_is_not_a_negative(self, fake_eutils, alt):
        calls = fake_eutils(RS80357382)
        r = va.lookup_clinvar("rs80357382", "17", "43106457", "T", alt)
        assert r["clinvar_significance"].startswith("Not determined")
        assert calls == []

    def test_esummary_record_error_is_not_a_negative(self, fake_eutils):
        broken = {"uids": ["17693"], "17693": {"uid": "17693", "error": "cannot get document summary"}}
        fake_eutils(broken)
        r = va.lookup_clinvar("rs80357382", "17", "43106457", "T", "C")
        assert r["clinvar_significance"].startswith("Not determined")

    def test_network_failure_is_explicit(self, monkeypatch):
        def boom(url, params):
            raise OSError("offline")
        monkeypatch.setattr(va, "_eutils_json", boom)
        assert va.lookup_clinvar("rs80357382", "17", "43106457", "T", "C")[
            "clinvar_significance"] == "Lookup failed"


class TestPathogenicCount:
    @pytest.mark.parametrize("value,expected", [
        ("Pathogenic", True),
        ("Likely pathogenic", True),
        ("Pathogenic/Likely pathogenic", True),
        ("Conflicting classifications of pathogenicity", False),
        ("Uncertain significance", False),
        ("Benign/Likely benign", False),
        ("No ClinVar record for this allele", False),
    ])
    def test_classification(self, value, expected):
        assert va.is_pathogenic_classification(value) is expected

    def test_report_does_not_count_conflicting_as_pathogenic(self, tmp_path):
        variants = [dict(DEMO_ANNOTATIONS[0],
                         clinvar_significance="Conflicting classifications of pathogenicity")]
        generate_report(variants, tmp_path)
        assert "**ClinVar Pathogenic/Likely Pathogenic**: 0" in (tmp_path / "report.md").read_text()
