# /// script
# requires-python = ">=3.10,<3.13"
# dependencies = ["transformers==4.41.2", "tokenizers==0.19.1", "sentencepiece==0.2.1", "protobuf==5.29.5"]
# ///
"""Build the π0 text tokenizer from Google Research's public PaliGemma SentencePiece release."""

import argparse
import hashlib
import json
import tempfile
from pathlib import Path
from urllib.request import urlopen

import sentencepiece
from transformers import AutoTokenizer, GemmaTokenizerFast

SOURCE = "https://storage.googleapis.com/big_vision/paligemma_tokenizer.model"
DEFAULT_OUT = Path(__file__).resolve().parents[2] / ".cache/pi0-3090/paligemma-tokenizer"
LOCAL_CONFIG = {"model_type": "paligemma", "transformers_version": "4.41.2"}
# Published object IDs at google/paligemma-3b-pt-224@35e4f46485b4d07967e7e9935bc3786aad50687c.
# LFS uses SHA-256, Git uses a SHA-1 blob ID.
OBJECT_IDS = {
    "tokenizer.model": "8986bb4f423f07f8c7f70d0dbe3526fb2316056c17bae71b1ea975e77a168fc6",
    "tokenizer.json": "ef6773c135b77b834de1d13c75a4c98ab7a3684ffd602d1831e1f1bf5467c563",
    "tokenizer_config.json": "960dcec0bccc6e594d865eceb63c8078e164cfb2",
    "special_tokens_map.json": "0c18fdd94629ea652e2ef36ed9a422474ad0a8e8",
    "added_tokens.json": "ff9246e420971b10c510b39a0de289132c2bf23f",
}


def check_file(path):
    expected = OBJECT_IDS[path.name]
    data = path.read_bytes()
    if len(expected) == 64:
        digest = hashlib.sha256(data)
    else:
        digest = hashlib.sha1(f"blob {len(data)}\0".encode() + data, usedforsecurity=False)
    if digest.hexdigest() != expected:
        raise ValueError(f"Unexpected object ID for {path}")


def verify(directory):
    for name in OBJECT_IDS:
        check_file(directory / name)
    if json.loads((directory / "config.json").read_bytes()) != LOCAL_CONFIG:
        raise ValueError(f"Unexpected local tokenizer dispatch configuration in {directory}")
    reference = sentencepiece.SentencePieceProcessor(model_file=str(directory / "tokenizer.model"))
    tokenizer = AutoTokenizer.from_pretrained(directory, local_files_only=True)
    tokenizer.padding_side = "right"
    for prompt in ("pick up the black bowl next to the ramekin and place it on the plate\n", "open the drawer\n"):
        expected = reference.encode(prompt, add_bos=True, add_eos=False)
        encoded = tokenizer(prompt, max_length=48, padding="max_length", truncation=True)
        padding = 48 - len(expected)
        if encoded.input_ids != expected + [reference.pad_id()] * padding:
            raise ValueError("Token IDs differ from the PaliGemma SentencePiece model")
        if encoded.attention_mask != [1] * len(expected) + [0] * padding:
            raise ValueError("Unexpected attention mask for right-padded π0 input")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Local tokenizer directory")
    output = parser.parse_args().out.resolve()
    if output.exists():
        verify(output)
    else:
        output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
            source = Path(tmp) / "tokenizer.model"
            with urlopen(SOURCE, timeout=60) as response:
                source.write_bytes(response.read())
            check_file(source)
            tokenizer = GemmaTokenizerFast(
                vocab_file=str(source), additional_special_tokens=["<image>"], processor_class="PaliGemmaProcessor"
            )
            staged = Path(tmp) / "tokenizer"
            tokenizer.save_pretrained(staged)
            # Transformers 5 uses the model type and converter version to select its tokenizer rules.
            # This local descriptor is independent of Google's full PaliGemma model config.
            (staged / "config.json").write_text(json.dumps(LOCAL_CONFIG, indent=2) + "\n", encoding="utf-8")
            verify(staged)
            staged.rename(output)
    print(output)


if __name__ == "__main__":
    main()
