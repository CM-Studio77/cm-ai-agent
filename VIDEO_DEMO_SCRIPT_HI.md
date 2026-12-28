# CM AI Agent — हिन्दी वीडियो डेमो स्क्रिप्ट

**श्रेय:** Keshav Raj — Creative Mind Studios
**लंबाई:** लगभग 5–7 मिनट
**डेमो का तरीका:** स्क्रीन रिकॉर्डिंग या `site/index.html` का animated HTML walkthrough। Website का walkthrough एक mock UI animation है, असली model response का रिकॉर्डिंग नहीं।

## रिकॉर्डिंग से पहले

- Desktop रिकॉर्डिंग में browser/dashboard और terminal दोनों readable रखें।
- `.env`, API key, email, account ID और निजी file paths छिपाएँ। वीडियो में केवल placeholder या Ollama local model दिखाएँ।
- अगर cloud API दिखानी हो, तो key वाला terminal line रिकॉर्ड न करें; key environment में पहले से set हो।
- Ollama demo के लिए Ollama service और चुना model पहले से चालू रखें।
- Antigravity restart demo से पहले unsaved काम save करें।

## Screen-by-screen योजना और voiceover

### 1. Intro — 0:00–0:35

**स्क्रीन:** Website hero, फिर local dashboard। Product title और author credit दिखाएँ।

**Voiceover:**

> “नमस्कार! मैं Keshav Raj, Creative Mind Studios से। यह CM AI Agent है—एक local-first AI gateway और dashboard, जहाँ आप अपने cloud provider या local model को एक ही जगह जोड़ सकते हैं। AGY-BYOM controls भी इसी product में जुड़े हैं, अलग dashboard की तरह नहीं।”

### 2. Install — 0:35–1:20

**स्क्रीन:** OS के अनुसार install commands। Windows या macOS/Linux में terminal खोलें; `.env` values को blur करें।

**Voiceover:**

> “पहले Node.js 20 या उससे नया और Git चाहिए। Windows में install.ps1 चलाएँ, macOS या Linux में install.sh। फिर cm-ai init local setup बनाता है और cm-ai start gateway चालू करता है। यह gateway आपके अपने device पर चलता है।”

**स्क्रीन पर कमांड:**

```text
Windows: .\cm-ai.bat init  →  .\cm-ai.bat start
macOS/Linux: ./cm-ai init   →  ./cm-ai start
```

### 3. Add Model — 1:20–2:35

**स्क्रीन:** Dashboard के Custom Provider form में Base URL, model ID और dialect दिखाएँ। फिर config builder पर जाएँ। वास्तविक API key न दिखाएँ। Local demo के लिए Ollama form/CLI दिखाएँ।

**Voiceover:**

> “अब provider जोड़ते हैं। Cloud API के लिए key को environment variable या local dashboard में रखें—इसे command history, screenshot या GitHub में न रखें। Local Ollama के लिए Base URL 127.0.0.1 पर रहेगा और no-key विकल्प चुना जा सकता है। Model ID वही होना चाहिए जो provider सच में देता है।”

**स्क्रीन पर कमांड:**

```bash
./cm-ai add-model --id ollama-qwen --name "Ollama Qwen" \
  --base-url http://127.0.0.1:11434/v1 \
  --model qwen2.5-coder:7b --no-key
```

### 4. Health और List — 2:35–3:20

**स्क्रीन:** `cm-ai health` और `cm-ai list` का output। Active/inactive status दिखाएँ; किसी key का value नहीं।

**Voiceover:**

> “Sync से पहले health check gateway, provider और model routes की स्थिति बताता है। यह सामान्य health check कोई paid model inference नहीं भेजता। List में Active route और fallback देख सकते हैं। अगर model unavailable है, तो पहले key, endpoint, exact model ID और local runtime जाँचें।”

### 5. Antigravity Sync — 3:20–4:15

**स्क्रीन:** AGY-BYOM CLI installed होने की सूचना, फिर `cm-ai sync`, फिर `cm-ai verify`। Settings में model picker दिखाएँ।

**Voiceover:**

> “Antigravity के असली settings sync और picker verification के लिए official AGY-BYOM CLI चाहिए। CM AI Agent केवल अभी active models को sync करता है। Sync के बाद verify चलाएँ। अगर model picker refresh नहीं हुआ, तो अगला step graceful restart है।”

### 6. Fix Error — 4:15–5:35

**स्क्रीन:** पहले एक known local model बंद करके unavailable status दिखाएँ; फिर runtime चालू करें और `cm-ai health` दोबारा चलाएँ। कोई invalid public key दर्ज न करें। इसके बाद Antigravity के बाहर restart command दिखाएँ।

**Voiceover:**

> “यहाँ model unavailable दिख रहा है, क्योंकि local runtime बंद है। पहले Ollama चालू करते हैं और देखते हैं कि Base URL सही है। अब health फिर चलाते हैं—route active हो गया। Antigravity restart के लिए command सामान्य close का अनुरोध करती है और catalog request की पुष्टि करती है। अगर restart tool न मिले, तो काम save करें, app को menu से Quit करें, फिर खोलें। Force kill को first fix न बनाएँ।”

### 7. Outro — 5:35–6:00

**स्क्रीन:** Website docs, Hindi setup guide और repository links। अंतिम frame पर credit।

**Voiceover:**

> “इतना ही—local gateway, model list, diagnostics और Antigravity sync एक ही workflow में। Installation steps और troubleshooting के लिए README और हिन्दी setup guide देखें। मैं Keshav Raj, Creative Mind Studios। धन्यवाद!”

## End card

**CM AI Agent**
**Keshav Raj — Creative Mind Studios**
`https://github.com/CM-Studio77/cm-ai-agent`
`https://cm-studio77.github.io/cm-ai-agent/`
