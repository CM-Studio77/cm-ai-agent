# CM AI Agent — शुरुआती सेटअप (सरल हिन्दी)

**लेखक / श्रेय:** Keshav Raj — Creative Mind Studios
**ज़रूरत:** Node.js 20 या नया संस्करण, Git; Docker वाले तरीके के लिए Docker Compose। यह प्रोजेक्ट Node.js पर चलता है—Python या virtual environment की ज़रूरत नहीं।

## 1. इंस्टॉल और शुरू करें

### Windows 10/11 (PowerShell)

```powershell
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
.\cm-ai.bat init
.\cm-ai.bat start
```

सर्वर चालू रखने के लिए यह PowerShell विंडो खुली रहने दें। दूसरी विंडो में जाँचें:

```powershell
.\cm-ai.bat health
.\cm-ai.bat list
```

### macOS / Linux / WSL2

```bash
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
bash install.sh
./cm-ai init
./cm-ai start
```

दूसरे टर्मिनल में `./cm-ai health` और `./cm-ai list` चलाएँ। WSL2 में Node.js और Git उसी Linux वितरण में लगाएँ।

### Android Termux

```bash
pkg update -y
pkg install -y git
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
bash install_termux.sh
./cm-ai start
```

Termux में ब्राउज़र डैशबोर्ड चलेगा; Electron desktop app Android पर समर्थित नहीं है। Android battery saver पृष्ठभूमि प्रक्रिया रोक सकता है।

### Docker Compose

```bash
git clone https://github.com/CM-Studio77/cm-ai-agent.git
cd cm-ai-agent
docker compose up --build -d
```

फिर `http://127.0.0.1:8000` खोलें। स्थिति जाँचने के लिए `docker compose exec cm-ai-agent node scripts/check-gateway.mjs` चलाएँ। `docker compose down` डेटा बचाता है; `docker compose down -v` named volume और उसमें रखा डेटा मिटाता है।

## 2. मॉडल जोड़ें

पहले gateway चालू करें। फिर **Dashboard → Providers / Custom Provider** में Base URL, model ID और API key भरें। API key इस डिवाइस की `.env` फाइल में रहती है; Git में नहीं जाती।

### Free-tier API provider का उदाहरण

किसी provider का free tier, model ID, सीमा और उपलब्धता बदल सकती है—provider की अपनी वेबसाइट पर वर्तमान जानकारी जाँचें। कुंजी को command में सीधे न लिखें। पहले environment variable सेट करें:

**PowerShell:**

```powershell
$env:CM_AI_PROVIDER_KEY = "अपनी-कुंजी-यहाँ"
.\cm-ai.bat add-model --id openrouter --name OpenRouter --base-url https://openrouter.ai/api/v1 --model PROVIDER_SE_MODEL_ID --api-key-env CM_AI_PROVIDER_KEY
```

**macOS / Linux / WSL2 / Termux:**

```bash
export CM_AI_PROVIDER_KEY='अपनी-कुंजी-यहाँ'
./cm-ai add-model --id openrouter --name OpenRouter --base-url https://openrouter.ai/api/v1 --model PROVIDER_SE_MODEL_ID --api-key-env CM_AI_PROVIDER_KEY
```

`PROVIDER_SE_MODEL_ID` को provider से मिले सही model ID से बदलें। जोड़ने के बाद ये जाँचें:

```bash
./cm-ai health
./cm-ai list
```

अगर इस समय कोई model उपलब्ध नहीं है, तो यह free-tier/API provider की quota, endpoint या model availability की वजह से हो सकता है—यह gateway की ओर से guaranteed free service नहीं है।

### Ollama local model का उदाहरण

1. Ollama इंस्टॉल और चालू करें।
2. मॉडल डाउनलोड करें, उदाहरण:

```bash
ollama pull qwen2.5-coder:7b
```

3. CM AI Agent में जोड़ें:

```bash
./cm-ai add-model --id ollama-qwen --name "Ollama Qwen" --base-url http://127.0.0.1:11434/v1 --model qwen2.5-coder:7b --no-key
```

Windows में यही उदाहरण इस तरह चलाएँ:

```powershell
.\cm-ai.bat add-model --id ollama-qwen --name "Ollama Qwen" --base-url http://127.0.0.1:11434/v1 --model qwen2.5-coder:7b --no-key
```

Local model के लिए Ollama सेवा चालू होनी चाहिए। OpenAI-compatible `/v1` endpoint ही इस्तेमाल करें।

## 3. Antigravity में sync करके Active करें

CM AI Agent का gateway और Antigravity integration अलग-अलग हैं। Antigravity settings में model sync, picker verification और सुरक्षित restart के लिए **official AGY-BYOM CLI** की ज़रूरत है। उसे उसके verified official installer से इंस्टॉल करें:

**Windows PowerShell / CMD:**

```powershell
npx.cmd -y agy-byom@latest install --no-restart
```

**macOS / Linux / WSL2:**

```bash
npx -y agy-byom@latest install --no-restart
```

इसके बाद source वाले CM AI Agent project root में:

```bash
./cm-ai sync
./cm-ai status
./cm-ai verify
```

Windows पर `./cm-ai` की जगह `.\cm-ai.bat` चलाएँ। `cm-ai sync` केवल gateway की **active** model list भेजता है। Model picker तुरंत न बदले तो save करके Antigravity बंद करें और सामान्य रूप से फिर खोलें; restart command नीचे दिया है। Docker में `cm-ai sync` host machine के terminal से चलाएँ, जहाँ AGY-BYOM CLI installed हो।

## 4. “Unavailable” या restart error को जल्दी ठीक करें

1. **Gateway और route जाँचें:** `./cm-ai health` और `./cm-ai list` चलाएँ। Windows पर `.\cm-ai.bat health` और `.\cm-ai.bat list` चलाएँ।
2. **Provider जाँचें:** `.env` में key मौजूद हो, Base URL सही हो, और provider द्वारा स्वीकार किया गया exact model ID इस्तेमाल हो। Key की पूरी value terminal या screenshot में साझा न करें।
3. **Local runtime जाँचें:** Ollama/LM Studio चालू हो; model डाउनलोड हो; dashboard से Detect Local AI चलाएँ।
4. **Fallback देखें:** dashboard में active fallback target रखें। Free-tier provider की quota/availability बदल सकती है; दूसरी active route मदद कर सकती है।
5. **Antigravity sync दोहराएँ:** `./cm-ai sync`। फिर `./cm-ai doctor` या `./cm-ai verify` से integration chain जाँचें। `./cm-ai health --deep` AGY-BYOM diagnostics चलाता है और वैकल्पिक network probes कर सकता है। सामान्य `health` कोई inference request नहीं भेजता।
6. **सुरक्षित restart:** Antigravity के बाहर terminal खोलकर `./cm-ai restart-antigravity` चलाएँ। यह सामान्य close माँगता है और restart के बाद catalog request की जाँच करता है। `--yes` तभी दें जब आपने अपना काम save कर लिया हो और restart की अनुमति देते हों।
7. **अगर restart CLI उपलब्ध न हो:** अपना काम save करें, Antigravity के menu से सामान्य रूप से Quit/Exit करें, पूरी तरह बंद होने दें, फिर खोलें और `./cm-ai verify` चलाएँ। `taskkill /F` या `kill -9` को सामान्य समाधान न बनाएँ।

Port error आए तो `.env` में `GATEWAY_PORT` बदलें और gateway फिर शुरू करें। Docker में Compose port mapping और `GATEWAY_PORT` एक-दूसरे से मिलाएँ।

## मुख्य CLI सूची

| काम | कमांड |
| --- | --- |
| पहली बार local setup | `./cm-ai init` |
| Gateway शुरू | `./cm-ai start` |
| Gateway की स्थिति | `./cm-ai status` |
| सभी models और status | `./cm-ai list` |
| local health check | `./cm-ai health` |
| Model जोड़ें | `./cm-ai add-model ...` |
| Custom provider/model हटाएँ | `./cm-ai remove-model provider-id` |
| Antigravity sync | `./cm-ai sync` |
| Provider/integration diagnostics | `./cm-ai doctor` / `./cm-ai verify` |
| सुरक्षित repair | `./cm-ai fix` |
| Antigravity graceful restart | `./cm-ai restart-antigravity` |
| Gateway graceful stop | `./cm-ai stop` |

Windows में CLI कमांड के लिए `.\cm-ai.bat` इस्तेमाल करें।

---

**Keshav Raj — Creative Mind Studios**
