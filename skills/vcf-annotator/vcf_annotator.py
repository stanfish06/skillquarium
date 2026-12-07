#!/usr/bin/env python3
"""
ClawBio — VCF Annotator Skill
Annotates VCF variants using ClinVar, gnomAD, and Ensembl VEP REST APIs.
Ranks variants by predicted impact and generates a reproducibility bundle.

Usage:
    python vcf_annotator.py --input variants.vcf --output report/
    python vcf_annotator.py --demo --output /tmp/demo
"""

import argparse
import os
import csv
import hashlib
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

try:
    import cyvcf2
    HAS_CYVCF2 = True
except ImportError:
    HAS_CYVCF2 = False

try:
    import pandas as pd
    HAS_PANDAS = True
except ImportError:
    HAS_PANDAS = False

# ── Constants ──────────────────────────────────────────────────────────────────
ENSEMBL_VEP_URL  = "https://rest.ensembl.org/vep/human/hgvs"
CLINVAR_API_URL  = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
CLINVAR_ESUMMARY_URL = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi"
CLINVAR_RETMAX   = 200
GNOMAD_API_URL   = "https://gnomad.broadinstitute.org/api"
TOOL_NAME        = "ClawBio-VCFAnnotator"
TOOL_EMAIL       = os.environ.get("NCBI_TOOL_EMAIL", "clawbio@example.com")

IMPACT_RANK = {"HIGH": 1, "MODERATE": 2, "LOW": 3, "MODIFIER": 4, "UNKNOWN": 5}

DISCLAIMER = (
    "\n---\n*ClawBio VCF Annotator is a research tool. "
    "Not a clinical diagnostic device. "
    "Always consult a qualified geneticist for clinical decisions.*\n"
)

# ── Demo data ──────────────────────────────────────────────────────────────────
# Synthetic illustrative values only. Coordinates, frequencies and pathogenicity
# calls below are invented to exercise the report layout; they match no genome
# build and no database record. Never quote them as annotations.
SYNTHETIC_DATA_NOTICE = (
    "Synthetic illustrative data — invented coordinates, frequencies and "
    "pathogenicity calls, not real annotations. Run without --demo to annotate "
    "against Ensembl VEP, ClinVar and gnomAD."
)

DEMO_VCF_CONTENT = """##fileformat=VCFv4.2
##source=ClawBio vcf-annotator synthetic demo (not a real genome build)
##FILTER=<ID=PASS,Description="All filters passed">
#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO
17\t43044295\tDEMO_VAR_1\tG\tA\t.\tPASS\t.
13\t32316461\tDEMO_VAR_2\tC\tT\t.\tPASS\t.
7\t117548628\tDEMO_VAR_3\tCTTT\tC\t.\tPASS\t.
19\t11089199\tDEMO_VAR_4\tT\tC\t.\tPASS\t.
1\t69515\tDEMO_VAR_5\tG\tA\t.\tPASS\t.
"""

DEMO_ANNOTATIONS = [
    {
        "chrom": "13",
        "pos": "32316461",
        "id": "DEMO_VAR_2",
        "ref": "C",
        "alt": "T",
        "gene": "BRCA2",
        "consequence": "stop_gained",
        "impact": "HIGH",
        "clinvar_significance": "Pathogenic",
        "clinvar_condition": "Familial cancer of breast",
        "gnomad_af": 0.000004,
        "gnomad_af_afr": 0.0,
        "gnomad_af_eur": 0.000006,
        "hgvs": "N/A",
        "sift": "deleterious",
        "polyphen": "probably_damaging",
    },
    {
        "chrom": "7",
        "pos": "117548628",
        "id": "DEMO_VAR_3",
        "ref": "CTTT",
        "alt": "C",
        "gene": "CFTR",
        "consequence": "frameshift_variant",
        "impact": "HIGH",
        "clinvar_significance": "Pathogenic",
        "clinvar_condition": "Cystic fibrosis",
        "gnomad_af": 0.021,
        "gnomad_af_afr": 0.0003,
        "gnomad_af_eur": 0.033,
        "hgvs": "N/A",
        "sift": "deleterious",
        "polyphen": "N/A",
    },
    {
        "chrom": "17",
        "pos": "43044295",
        "id": "DEMO_VAR_1",
        "ref": "G",
        "alt": "A",
        "gene": "BRCA1",
        "consequence": "missense_variant",
        "impact": "MODERATE",
        "clinvar_significance": "Pathogenic",
        "clinvar_condition": "Hereditary breast and ovarian cancer syndrome",
        "gnomad_af": 0.000008,
        "gnomad_af_afr": 0.0,
        "gnomad_af_eur": 0.000012,
        "hgvs": "N/A",
        "sift": "deleterious",
        "polyphen": "probably_damaging",
    },
    {
        "chrom": "19",
        "pos": "11089199",
        "id": "DEMO_VAR_4",
        "ref": "T",
        "alt": "C",
        "gene": "APOE",
        "consequence": "missense_variant",
        "impact": "MODERATE",
        "clinvar_significance": "Risk factor",
        "clinvar_condition": "Alzheimer disease",
        "gnomad_af": 0.147,
        "gnomad_af_afr": 0.232,
        "gnomad_af_eur": 0.143,
        "hgvs": "N/A",
        "sift": "tolerated",
        "polyphen": "benign",
    },
    {
        "chrom": "1",
        "pos": "69515",
        "id": "DEMO_VAR_5",
        "ref": "G",
        "alt": "A",
        "gene": "MTHFR",
        "consequence": "missense_variant",
        "impact": "MODERATE",
        "clinvar_significance": "Benign/Likely benign",
        "clinvar_condition": "Homocystinuria",
        "gnomad_af": 0.312,
        "gnomad_af_afr": 0.198,
        "gnomad_af_eur": 0.367,
        "hgvs": "N/A",
        "sift": "tolerated",
        "polyphen": "benign",
    },
]


# ── VCF parser ─────────────────────────────────────────────────────────────────

def parse_vcf(vcf_path: Path) -> list[dict]:
    """Parse a VCF file. Uses cyvcf2 if available, falls back to stdlib."""
    if HAS_CYVCF2:
        variants = []
        for v in cyvcf2.VCF(str(vcf_path)):
            variants.append({
                "chrom": str(v.CHROM).replace("chr", ""),
                "pos":   str(v.POS),
                "id":    v.ID or "",
                "ref":   v.REF,
                "alt":   v.ALT[0] if v.ALT else ".",
            })
        return variants

    # Stdlib fallback
    variants = []
    with open(vcf_path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split("\t")
            if len(parts) < 5:
                continue
            variants.append({
                "chrom": parts[0].replace("chr", ""),
                "pos":   parts[1],
                "id":    parts[2] if parts[2] != "." else "",
                "ref":   parts[3],
                "alt":   parts[4],
            })
    return variants


# ── Ensembl VEP ────────────────────────────────────────────────────────────────

def annotate_vep(variant: dict) -> dict:
    """Query Ensembl VEP REST API for a single variant."""
    chrom = variant["chrom"]
    pos   = variant["pos"]
    ref   = variant["ref"]
    alt   = variant["alt"]

    # Build HGVS notation for SNVs
    hgvs = f"{chrom}:g.{pos}{ref}>{alt}"
    url  = f"https://rest.ensembl.org/vep/human/hgvs/{urllib.parse.quote(hgvs)}"
    headers_str = "application/json"

    result = {
        "gene": "Unknown",
        "consequence": "unknown",
        "impact": "UNKNOWN",
        "hgvs": hgvs,
        "sift": "N/A",
        "polyphen": "N/A",
    }

    try:
        req = urllib.request.Request(
            url,
            headers={"Content-Type": "application/json", "Accept": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode())
        if data and isinstance(data, list):
            hit = data[0]
            tcs = hit.get("transcript_consequences", [{}])
            tc  = tcs[0] if tcs else {}
            result["gene"]        = tc.get("gene_symbol", "Unknown")
            result["consequence"] = tc.get("consequence_terms", ["unknown"])[0]
            result["impact"]      = tc.get("impact", "UNKNOWN")
            result["hgvs"]        = hit.get("id", hgvs)
            result["sift"]        = tc.get("sift_prediction", "N/A")
            result["polyphen"]    = tc.get("polyphen_prediction", "N/A")
        time.sleep(0.1)  # Ensembl rate limit
    except Exception as exc:
        print(f"  [warn] VEP failed for {hgvs}: {type(exc).__name__}: {exc}", file=sys.stderr)

    return result


# ── ClinVar ────────────────────────────────────────────────────────────────────

# GRCh38 RefSeq accessions of the assembled chromosomes (NCBI GCF_000001405.40
# assembly report). ClinVar's canonical SPDI is expressed on these sequences.
GRCH38_REFSEQ = {
    "NC_000001.11": "1", "NC_000002.12": "2", "NC_000003.12": "3",
    "NC_000004.12": "4", "NC_000005.10": "5", "NC_000006.12": "6",
    "NC_000007.14": "7", "NC_000008.11": "8", "NC_000009.12": "9",
    "NC_000010.11": "10", "NC_000011.10": "11", "NC_000012.12": "12",
    "NC_000013.11": "13", "NC_000014.9": "14", "NC_000015.10": "15",
    "NC_000016.10": "16", "NC_000017.11": "17", "NC_000018.10": "18",
    "NC_000019.10": "19", "NC_000020.11": "20", "NC_000021.9": "21",
    "NC_000022.11": "22", "NC_000023.11": "X", "NC_000024.10": "Y",
    "NC_012920.1": "MT",
}

PATHOGENIC_PREFIXES = ("pathogenic", "likely pathogenic")


def _normalize_allele(pos0: int, deleted: str, inserted: str) -> tuple[int, str, str]:
    """Trim the shared suffix, then the shared prefix (left-aligned minimal form)."""
    deleted, inserted = deleted.upper(), inserted.upper()
    while deleted and inserted and deleted[-1] == inserted[-1]:
        deleted, inserted = deleted[:-1], inserted[:-1]
    while deleted and inserted and deleted[0] == inserted[0]:
        deleted, inserted, pos0 = deleted[1:], inserted[1:], pos0 + 1
    return pos0, deleted, inserted


def vcf_allele_key(chrom: str, pos: str, ref: str, alt: str) -> tuple | None:
    """GRCh38 VCF allele -> (chrom, 0-based pos, deleted, inserted), or None."""
    try:
        pos0 = int(pos) - 1
    except (TypeError, ValueError):
        return None
    chrom = str(chrom).upper().removeprefix("CHR")
    chrom = "MT" if chrom == "M" else chrom
    if not ref or not alt or not ref.isalpha() or not alt.isalpha():
        return None  # multi-allelic ALT, symbolic allele or missing value
    return (chrom, *_normalize_allele(pos0, ref, alt))


def spdi_allele_key(spdi: str) -> tuple | None:
    """ClinVar canonical SPDI (GRCh38) -> (chrom, 0-based pos, deleted, inserted)."""
    parts = (spdi or "").split(":")
    if len(parts) != 4 or parts[0] not in GRCH38_REFSEQ:
        return None
    try:
        pos0 = int(parts[1])
    except ValueError:
        return None
    return (GRCH38_REFSEQ[parts[0]], *_normalize_allele(pos0, parts[2], parts[3]))


def is_pathogenic_classification(significance: str) -> bool:
    """Pathogenic / Likely pathogenic aggregate calls; not 'Conflicting ... pathogenicity'."""
    return (significance or "").strip().lower().startswith(PATHOGENIC_PREFIXES)


def _eutils_json(url: str, params: dict) -> dict:
    query = urllib.parse.urlencode({**params, "retmode": "json",
                                    "tool": TOOL_NAME, "email": TOOL_EMAIL})
    with urllib.request.urlopen(f"{url}?{query}", timeout=15) as resp:
        data = json.loads(resp.read().decode())
    time.sleep(0.34)  # NCBI: max 3 requests/second without an API key
    return data


def match_clinvar_records(summaries: dict, allele_key: tuple | None) -> list[dict]:
    """ESummary records describing exactly this allele (no haplotypes/compound records)."""
    matched = []
    for uid in summaries.get("uids", []):
        record = summaries.get(uid) or {}
        variation_set = record.get("variation_set") or []
        if len(variation_set) != 1:
            continue
        if allele_key and spdi_allele_key(variation_set[0].get("canonical_spdi")) == allele_key:
            matched.append(record)
    return matched


def lookup_clinvar(rsid: str, chrom: str = "", pos: str = "", ref: str = "", alt: str = "") -> dict:
    """ClinVar germline classification for the VCF allele, via ESearch then ESummary.

    An rsID can carry several ClinVar records (one per alternate allele, plus
    haplotypes), each with its own classification, so only single-variant records
    whose GRCh38 canonical SPDI equals this VCF allele are reported.
    """
    result = {
        "clinvar_significance": "Not found",
        "clinvar_condition": "",
        "clinvar_review_status": "",
        "clinvar_accession": "",
    }
    if not rsid or not rsid.lower().startswith("rs"):
        result["clinvar_significance"] = "Not queried (no rsID)"
        return result

    allele_key = vcf_allele_key(chrom, pos, ref, alt)
    if allele_key is None:
        # An unsplit multi-allelic, symbolic or missing ALT cannot be compared with
        # ClinVar's per-allele records; never report that as a negative.
        result["clinvar_significance"] = (
            "Not determined (ALT is multi-allelic, symbolic or missing; "
            "split and left-align with bcftools norm -m- first)"
        )
        return result

    try:
        search = _eutils_json(CLINVAR_API_URL, {"db": "clinvar", "term": rsid,
                                                "retmax": CLINVAR_RETMAX})
        ids = search.get("esearchresult", {}).get("idlist", [])
        total = int(search.get("esearchresult", {}).get("count", len(ids)) or 0)
        if not ids:
            return result
        summary = _eutils_json(CLINVAR_ESUMMARY_URL, {"db": "clinvar", "id": ",".join(ids)})
    except Exception as exc:
        print(f"  [warn] ClinVar lookup failed for {rsid}: {type(exc).__name__}: {exc}", file=sys.stderr)
        result["clinvar_significance"] = "Lookup failed"
        return result

    records = summary.get("result", {})
    matched = match_clinvar_records(records, allele_key)
    if not matched:
        unreadable = [uid for uid in records.get("uids", [])
                      if (records.get(uid) or {}).get("error") or uid not in records]
        if total > len(ids):
            status = f"Not determined ({total} ClinVar records for {rsid}; only {len(ids)} checked)"
        elif unreadable:
            status = f"Not determined ({len(unreadable)} ClinVar records for {rsid} could not be retrieved)"
        else:
            status = "No ClinVar record for this allele"
        result["clinvar_significance"] = status
        return result

    def unique(values):
        return list(dict.fromkeys(v for v in values if v))

    germline = [r.get("germline_classification") or {} for r in matched]
    result["clinvar_significance"] = " | ".join(unique(g.get("description") for g in germline)) or "Not provided"
    result["clinvar_review_status"] = " | ".join(unique(g.get("review_status") for g in germline))
    result["clinvar_condition"] = "; ".join(unique(
        t.get("trait_name") for g in germline for t in (g.get("trait_set") or [])
    ))
    result["clinvar_accession"] = ", ".join(unique(r.get("accession") for r in matched))
    return result


# ── gnomAD ─────────────────────────────────────────────────────────────────────

def lookup_gnomad(chrom: str, pos: str, ref: str, alt: str) -> dict:
    """Query gnomAD GraphQL API for allele frequency."""
    result = {"gnomad_af": None, "gnomad_af_afr": None, "gnomad_af_eur": None}
    query = """
    query($variantId: String!) {
      variant(variantId: $variantId, dataset: gnomad_r4) {
        genome { af
          populations { id af }
        }
      }
    }
    """
    variant_id = f"{chrom}-{pos}-{ref}-{alt}"
    payload = json.dumps({
        "query": query,
        "variables": {"variantId": variant_id}
    }).encode()

    try:
        req = urllib.request.Request(
            GNOMAD_API_URL,
            data=payload,
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode())
        genome = (data.get("data", {}).get("variant") or {}).get("genome") or {}
        result["gnomad_af"] = genome.get("af")
        pops = genome.get("populations", [])
        for pop in pops:
            if pop["id"] == "afr":
                result["gnomad_af_afr"] = pop["af"]
            elif pop["id"] == "nfe":
                result["gnomad_af_eur"] = pop["af"]
        time.sleep(0.2)
    except Exception as exc:
        print(f"  [warn] gnomAD lookup failed for {variant_id}: {type(exc).__name__}: {exc}", file=sys.stderr)

    return result


# ── Full annotation pipeline ───────────────────────────────────────────────────

def annotate_variants(variants: list[dict]) -> list[dict]:
    """Run full annotation pipeline for a list of variants."""
    annotated = []
    for i, v in enumerate(variants, 1):
        print(f"  Annotating variant {i}/{len(variants)}: "
              f"{v['chrom']}:{v['pos']} {v['ref']}>{v['alt']}")

        ann = {**v}
        vep    = annotate_vep(v)
        clinvar = lookup_clinvar(v.get("id", ""), v["chrom"], v["pos"], v["ref"], v["alt"])
        gnomad  = lookup_gnomad(v["chrom"], v["pos"], v["ref"], v["alt"])

        ann.update(vep)
        ann.update(clinvar)
        ann.update(gnomad)
        annotated.append(ann)

    # Sort by impact rank
    annotated.sort(key=lambda x: IMPACT_RANK.get(x.get("impact", "UNKNOWN"), 5))
    return annotated


# ── Report generation ──────────────────────────────────────────────────────────

def generate_report(
    variants: list[dict],
    output_dir: Path,
    input_label: str = "input.vcf",
    synthetic: bool = False,
) -> None:
    """Write markdown report, JSON, CSV, and reproducibility bundle."""
    output_dir.mkdir(parents=True, exist_ok=True)
    (output_dir / "tables").mkdir(exist_ok=True)
    (output_dir / "reproducibility").mkdir(exist_ok=True)

    now   = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    total = len(variants)
    high  = sum(1 for v in variants if v.get("impact") == "HIGH")
    mod   = sum(1 for v in variants if v.get("impact") == "MODERATE")
    low   = sum(1 for v in variants if v.get("impact") == "LOW")
    path_count = sum(
        1 for v in variants
        if is_pathogenic_classification(v.get("clinvar_significance", ""))
    )

    # ── report.md ──
    lines = [
        "# 🦖 ClawBio VCF Annotator Report",
        "",
        f"**Input**: {input_label}  ",
        *(["**Data**: SYNTHETIC — not real annotations  "] if synthetic else []),
        f"**Date**: {now}  ",
        f"**Total variants**: {total}  ",
        f"**HIGH impact**: {high} | **MODERATE**: {mod} | **LOW**: {low}  ",
        f"**ClinVar Pathogenic/Likely Pathogenic**: {path_count}",
        "",
        "---",
        "",
        "## Summary",
        "",
        (
            f"**{SYNTHETIC_DATA_NOTICE}** These {total} records were not annotated "
            f"against any database."
            if synthetic
            else f"Annotated {total} variants against Ensembl VEP, ClinVar, and gnomAD."
        )
        + f" {high} variant(s) carry HIGH impact consequences. "
        f"{path_count} variant(s) are classified as Pathogenic or Likely Pathogenic "
        f"in ClinVar. Variants are ranked by predicted functional impact below.",
        "",
        "---",
        "",
        "## Variant Table",
        "",
        "| # | Gene | Variant | Consequence | Impact | ClinVar | gnomAD AF |",
        "|---|------|---------|-------------|--------|---------|-----------|",
    ]

    for i, v in enumerate(variants, 1):
        af = v.get("gnomad_af")
        af_str = f"{af:.6f}" if af is not None else "N/A"
        sig = v.get("clinvar_significance", "Not found")
        lines.append(
            f"| {i} | {v.get('gene','?')} | "
            f"{v['chrom']}:{v['pos']} {v['ref']}>{v['alt']} | "
            f"{v.get('consequence','?')} | "
            f"**{v.get('impact','?')}** | "
            f"{sig} | "
            f"{af_str} |"
        )

    lines += ["", "---", "", "## Detailed Annotations", ""]

    for i, v in enumerate(variants, 1):
        af     = v.get("gnomad_af")
        af_afr = v.get("gnomad_af_afr")
        af_eur = v.get("gnomad_af_eur")
        lines += [
            f"### {i}. {v.get('gene','Unknown')} — "
            f"{v['chrom']}:{v['pos']} {v['ref']}>{v['alt']}",
            "",
            f"| Field | Value |",
            f"|-------|-------|",
            f"| **rsID** | {v.get('id') or 'N/A'} |",
            f"| **HGVS** | {v.get('hgvs','N/A')} |",
            f"| **Consequence** | {v.get('consequence','N/A')} |",
            f"| **Impact** | {v.get('impact','N/A')} |",
            f"| **SIFT** | {v.get('sift','N/A')} |",
            f"| **PolyPhen** | {v.get('polyphen','N/A')} |",
            f"| **ClinVar** | {v.get('clinvar_significance','Not found')} |",
            f"| **ClinVar Condition** | {v.get('clinvar_condition') or 'N/A'} |",
            f"| **ClinVar Review Status** | {v.get('clinvar_review_status') or 'N/A'} |",
            f"| **ClinVar Accession** | {v.get('clinvar_accession') or 'N/A'} |",
            f"| **gnomAD AF (global)** | "
            f"{'%.6f' % af if af is not None else 'N/A'} |",
            f"| **gnomAD AF (AFR)** | "
            f"{'%.6f' % af_afr if af_afr is not None else 'N/A'} |",
            f"| **gnomAD AF (EUR)** | "
            f"{'%.6f' % af_eur if af_eur is not None else 'N/A'} |",
            "",
        ]

    lines += ["---", DISCLAIMER]

    (output_dir / "report.md").write_text("\n".join(lines), encoding="utf-8")

    # ── results.json ──
    (output_dir / "results.json").write_text(
        json.dumps(variants, indent=2), encoding="utf-8"
    )

    # ── tables/variants.csv ──
    csv_fields = [
        "chrom","pos","id","ref","alt","gene","consequence","impact",
        "hgvs","sift","polyphen","clinvar_significance","clinvar_condition",
        "clinvar_review_status","clinvar_accession",
        "gnomad_af","gnomad_af_afr","gnomad_af_eur",
    ]
    csv_path = output_dir / "tables" / "variants.csv"
    if HAS_PANDAS:
        df = pd.DataFrame(variants)
        # Keep only known columns that exist
        existing = [c for c in csv_fields if c in df.columns]
        df[existing].to_csv(csv_path, index=False)
    else:
        with open(csv_path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=csv_fields, extrasaction="ignore")
            w.writeheader()
            w.writerows(variants)

    # ── reproducibility bundle ──
    commands = f"""#!/usr/bin/env bash
# ClawBio VCF Annotator — portable reproducibility bundle
# Generated: {now}
# Input: {input_label}
#
# How to replay:
#   bash reproducibility/commands.sh
# from anywhere inside the repository clone.

set -euo pipefail

# ── Locate repo root ──────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${{BASH_SOURCE[0]}}")" && pwd)"
REPO_ROOT="$SCRIPT_DIR"
while [[ ! -d "$REPO_ROOT/skills" && "$REPO_ROOT" != "/" ]]; do
  REPO_ROOT="$(dirname "$REPO_ROOT")"
done
if [[ ! -d "$REPO_ROOT/skills" ]]; then
  echo "ERROR: Could not locate repo root (no skills/ directory found)" >&2
  exit 1
fi

# ── Replay command ────────────────────────────────────────────────────────────
python "$REPO_ROOT/skills/vcf-annotator/vcf_annotator.py" \\
    --input "{input_label}" \\
    --output "./vcf_report"
"""
    (output_dir / "reproducibility" / "commands.sh").write_text(commands)

    env_yml = f"""name: clawbio-vcf-annotator
channels:
  - defaults
dependencies:
  - python=3.11
  - pip
# Generated: {now}
# No extra packages required — uses only Python stdlib
"""
    (output_dir / "reproducibility" / "environment.yml").write_text(env_yml)

    # ── SHA-256 checksums ──
    checksums = {}
    for fpath in output_dir.rglob("*"):
        if fpath.is_file() and "checksums" not in fpath.name:
            h = hashlib.sha256(fpath.read_bytes()).hexdigest()
            checksums[str(fpath.relative_to(output_dir))] = h
    checksum_lines = "\n".join(f"{h}  {f}" for f, h in checksums.items())
    (output_dir / "reproducibility" / "checksums.sha256").write_text(checksum_lines)

    print(f"\n✅ Report: {output_dir}/report.md")
    print(f"📊 {total} variants | HIGH: {high} | Pathogenic: {path_count}")
    print(f"🔒 Checksums: {output_dir}/reproducibility/checksums.sha256")


# ── Main ───────────────────────────────────────────────────────────────────────

def main() -> None:
    parser = argparse.ArgumentParser(
        description="ClawBio VCF Annotator — variant annotation with ClinVar, gnomAD, VEP"
    )
    parser.add_argument("--input",  type=str, help="Input VCF file path")
    parser.add_argument("--output", type=str, default="vcf_report", help="Output directory")
    parser.add_argument("--demo",   action="store_true", help="Run with built-in demo data")
    args = parser.parse_args()

    if not args.demo and not args.input:
        parser.error("Provide --input or use --demo")

    output_dir = Path(args.output)

    if args.demo:
        print("🦖 ClawBio VCF Annotator — DEMO MODE")
        print("   Using built-in demo variants (no network calls)")
        print(f"   {SYNTHETIC_DATA_NOTICE}")
        variants    = DEMO_ANNOTATIONS
        input_label = "demo_variants.vcf (synthetic)"
    else:
        print("🦖 ClawBio VCF Annotator")
        vcf_path = Path(args.input)
        if not vcf_path.exists():
            print(f"ERROR: File not found: {vcf_path}", file=sys.stderr)
            sys.exit(1)
        print(f"   Input : {vcf_path}")
        print(f"   Output: {output_dir}")
        print()

        print("📂 Parsing VCF …")
        raw_variants = parse_vcf(vcf_path)
        print(f"   Found {len(raw_variants)} variants")

        print("🔬 Annotating with VEP + ClinVar + gnomAD …")
        variants    = annotate_variants(raw_variants)
        input_label = str(vcf_path)

    print("\n📝 Generating report …")
    generate_report(variants, output_dir, input_label, synthetic=args.demo)


if __name__ == "__main__":
    main()
