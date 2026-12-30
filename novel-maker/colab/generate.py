"""Run only on a Colab GPU. No project files or credentials are read."""
import subprocess
import sys

MODEL = "google/gemma-4-E2B-it"
PROMPT = "閉館後の天文台で、観測記録に明日の日付を見つける場面を、三人称で400字ほど書いてください。"
PACKAGES = ["transformers==5.25.1", "accelerate>=1.10,<2", "bitsandbytes>=0.48,<1"]


def generate(prompt):
    import torch
    from transformers import AutoProcessor, AutoModelForMultimodalLM, BitsAndBytesConfig

    processor = AutoProcessor.from_pretrained(MODEL)
    model = AutoModelForMultimodalLM.from_pretrained(
        MODEL, device_map={"": 0}, dtype=torch.float16,
        quantization_config=BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_compute_dtype=torch.float16
        ),
    ).eval()
    messages = [
        {"role": "system", "content": "日本語で小説の本文だけを書いてください。"},
        {"role": "user", "content": prompt},
    ]
    inputs = processor.apply_chat_template(
        messages, tokenize=True, return_dict=True, return_tensors="pt",
        add_generation_prompt=True, enable_thinking=False,
    ).to(model.device)
    with torch.inference_mode():
        output = model.generate(**inputs, max_new_tokens=1024, do_sample=True,
                                temperature=0.8, top_p=0.95)
    return processor.decode(output[0][inputs["input_ids"].shape[-1]:],
                            skip_special_tokens=True).strip()


def main(prompt):
    import importlib.util
    if not importlib.util.find_spec("google") or not importlib.util.find_spec("google.colab"):
        raise SystemExit("Colab ランタイムで実行してください。")
    subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv"], check=True)
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", *PACKAGES], check=True)
    print(MODEL, flush=True)
    print(generate(prompt))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) == 2 and not sys.argv[1].startswith("-") else PROMPT)
