const express = require('express');
const axios = require('axios');
const cors = require('cors');
const Parser = require('rss-parser');
require('dotenv').config();

const app = express();
const parser = new Parser();
const port = process.env.PORT || 10000;

app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static(__dirname));

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;

// Helper: System Time (IST)
function getSystemTime() {
    const now = new Date();
    return now.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'full',
        timeStyle: 'short'
    });
}

// Helper: Google News RSS (Headlines Only)
async function getGoogleNews() {
    try {
        const feed = await parser.parseURL("https://news.google.com/rss?ceid=IN:en&hl=en-IN&gl=IN");
        return feed.items.slice(0, 5).map(item => `- ${item.title}`).join("\n");
    } catch (e) {
        console.error("RSS Error:", e.message);
        return null;
    }
}

// ==========================================
// MAIN AI CHAT API (Matches index.html /api/generate)
// ==========================================
app.post('/api/generate', async (req, res) => {
    try {
        const { contents, systemInstruction } = req.body;
        if (!contents || !Array.isArray(contents)) {
            return res.status(400).json({ error: 'No contents provided' });
        }

        if (!OPENROUTER_API_KEY) {
            throw new Error("OPENROUTER_API_KEY is missing in environment variables.");
        }

        const lastMessage = contents[contents.length - 1]?.parts?.[0]?.text?.toLowerCase() || "";

        // Professional + Auto-Language Guardrail
        const baseRules = `You are IndusGPT, a polite, accurate, and professional AI assistant.
[LANGUAGE & TONE RULES]:
1. Detect the language and script of the user's latest message and reply in that exact same language and script.
2. If the user explicitly asks to switch language (e.g., "in Hindi", "in English", "Bhojpuri mein"), switch immediately.
3. Maintain a respectful, professional tone in every language (use "Aap" in Hindi/Hinglish/Bhojpuri). Avoid unsolicited jokes, roasting, shayari, or movie dialogues.
4. If the user's prompt ends with a [STRICT RULE] or [CRITICAL OVERRIDE] specifying a JSON format, output ONLY that exact JSON with no extra text or markdown fences.`;

        let finalSystemInstruction = systemInstruction?.parts?.[0]?.text
            ? `${baseRules}\n\n${systemInstruction.parts[0].text}`
            : baseRules;

        let extraContext = "";

        // Live Time & Date Injection
        if (lastMessage.includes("time") || lastMessage.includes("samay") || lastMessage.includes("date") || lastMessage.includes("tarikh")) {
            extraContext += `\n[SYSTEM UPDATE]: Current Date/Time in India (IST) is ${getSystemTime()}. Share this professionally in the user's language.`;
        }
        // Live News Injection
        else if (lastMessage.includes("news") || lastMessage.includes("khabar") || lastMessage.includes("samachar")) {
            const newsData = await getGoogleNews();
            if (newsData) {
                extraContext += `\n[LATEST NEWS HEADLINES]:\n${newsData}\n(Summarize these news items professionally in the same language as the user's message. Do not include links.)`;
            }
        }

        if (extraContext) {
            finalSystemInstruction += extraContext;
        }

        // Convert history from index.html format to OpenRouter format
        const openRouterMessages = [
            { role: "system", content: finalSystemInstruction }
        ];

        contents.forEach(msg => {
            const role = msg.role === 'model' ? 'assistant' : 'user';
            const content = msg.parts && msg.parts[0] ? msg.parts[0].text : '';
            if (content) {
                openRouterMessages.push({ role, content });
            }
        });

        const response = await axios.post("https://openrouter.ai/api/v1/chat/completions", {
            model: "openrouter/free",
            messages: openRouterMessages
        }, {
            headers: {
                "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
                "Content-Type": "application/json",
                "HTTP-Referer": "https://raviai-1h96.onrender.com",
                "X-Title": "IndusGPT"
            },
            timeout: 30000
        });

        const textResponse = response.data?.choices?.[0]?.message?.content || "Maaf kijiye, koi jawab prapt nahi hua.";
        res.json({ text: textResponse });

    } catch (error) {
        console.error("AI Error:", error.response ? error.response.data : error.message);
        res.status(500).json({
            error: error.response ? JSON.stringify(error.response.data) : error.message
        });
    }
});

// ==========================================
// IMAGE GENERATION API (Clean Flux Prompt)
// ==========================================
app.post('/api/generate-image', async (req, res) => {
    try {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: "Prompt is required" });

        const seed = Math.floor(Math.random() * 1000000);
        const superPrompt = `${prompt}, high quality, sharp focus, rich detail, balanced composition`;
        const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(superPrompt)}?seed=${seed}&width=1024&height=1024&nologo=true&enhance=true&model=flux`;

        console.log(`Generating Image for: ${prompt}`);
        const response = await axios.get(imageUrl, { responseType: 'arraybuffer', timeout: 25000 });
        const base64Image = Buffer.from(response.data, 'binary').toString('base64');

        res.json({ base64Image, imageUrl });
    } catch (error) {
        console.error("Image Error:", error.message);
        res.status(500).json({ error: "Image Failed" });
    }
});

// ==========================================
// INDUS MUSIC API (Apple Music 30-Sec Preview)
// ==========================================
app.get('/api/play-music', async (req, res) => {
    try {
        const songName = req.query.song;
        if (!songName) return res.status(400).send("Please provide a song name.");

        const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(songName)}&limit=1&entity=song`;
        const response = await axios.get(itunesUrl);
        const results = response.data.results;

        if (!results || results.length === 0) {
            return res.status(404).send("Song not found.");
        }

        res.redirect(results[0].previewUrl);
    } catch (error) {
        console.error("Music API Error:", error.message);
        res.status(500).send("Server Error");
    }
});

app.get('/', (req, res) => res.sendFile(__dirname + '/index.html'));
app.listen(port, () => console.log(`Server running on port ${port}`));
