// ECHO FRONTEND
// Replace this after deploying the backend.
// Example: https://your-echo-api.example.com
const API_BASE_URL = "";

const $ = (id) => document.getElementById(id);

let selectedImage = null;
let detector = null;
let detectedObjects = [];
let chatHistory = [];

const languageSelect = $("language");

// Navigation
document.querySelectorAll(".tab").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));

    button.classList.add("active");
    $(button.dataset.tab).classList.add("active");
  });
});

// Image upload
$("imageInput").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    setScanStatus("Please choose an image file.");
    return;
  }

  if (file.size > 8 * 1024 * 1024) {
    setScanStatus("Please choose an image smaller than 8 MB.");
    return;
  }

  selectedImage = file;
  detectedObjects = [];

  const image = new Image();
  image.onload = () => {
    const canvas = $("previewCanvas");
    const ctx = canvas.getContext("2d");

    const scale = Math.min(1000 / image.width, 1000 / image.height, 1);
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);

    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    canvas.hidden = false;
    $("emptyState").hidden = true;
    $("detectBtn").disabled = false;
    $("analyzeBtn").disabled = false;
    $("detections").innerHTML = "";
    $("imageAnswer").hidden = true;

    setScanStatus("Image ready. Select Detect objects or Ask ECHO about image.");
    URL.revokeObjectURL(image.src);
  };

  image.onerror = () => setScanStatus("Could not open that image.");
  image.src = URL.createObjectURL(file);
});

function setScanStatus(message) {
  $("scanStatus").textContent = message;
}

// Load object detection model only when needed
async function getDetector() {
  if (detector) return detector;

  if (!window.tf || !window.cocoSsd) {
    throw new Error("The object detection library could not load. Check your internet connection.");
  }

  setScanStatus("Loading object detection model...");
  await tf.ready();
  detector = await cocoSsd.load();
  return detector;
}

$("detectBtn").addEventListener("click", async () => {
  if (!$("previewCanvas").width) return;

  $("detectBtn").disabled = true;
  $("detections").innerHTML = "";

  try {
    const model = await getDetector();
    const canvas = $("previewCanvas");
    const predictions = await model.detect(canvas);

    detectedObjects = predictions;
    drawDetections(predictions);

    if (!predictions.length) {
      setScanStatus("No supported objects detected. Try a clearer image.");
    } else {
      setScanStatus(`Detected ${predictions.length} possible object(s).`);
      showDetections(predictions);
    }
  } catch (error) {
    setScanStatus(error.message || "Detection failed.");
  } finally {
    $("detectBtn").disabled = false;
  }
});

function drawDetections(predictions) {
  const canvas = $("previewCanvas");
  const ctx = canvas.getContext("2d");

  // Redraw the original image first, then draw the detection boxes.
  const image = new Image();
  image.onload = () => {
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    predictions.forEach(item => {
      const [x, y, width, height] = item.bbox;

      ctx.strokeStyle = "#9b8cff";
      ctx.lineWidth = Math.max(2, canvas.width / 250);
      ctx.strokeRect(x, y, width, height);

      const label = `${item.class} ${Math.round(item.score * 100)}%`;
      ctx.font = "bold 14px Arial";
      const textWidth = ctx.measureText(label).width + 12;

      ctx.fillStyle = "#6b5ce7";
      ctx.fillRect(x, Math.max(0, y - 25), textWidth, 25);

      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, x + 6, Math.max(17, y - 8));
    });
  };

  image.src = canvas.toDataURL("image/png");
}

function showDetections(predictions) {
  const container = $("detections");
  container.innerHTML = "";

  predictions.forEach(item => {
    const card = document.createElement("article");
    card.className = "object-card";

    const title = document.createElement("h3");
    title.textContent = item.class;

    const confidence = document.createElement("p");
    confidence.textContent =
      `Model confidence: ${Math.round(item.score * 100)}%`;

    const note = document.createElement("p");
    note.textContent =
      "This is a model prediction, not a guarantee that the object has been identified correctly.";

    card.append(title, confidence, note);
    container.appendChild(card);
  });
}

// Send image to backend for AI analysis
$("analyzeBtn").addEventListener("click", async () => {
  if (!selectedImage) return;

  if (!API_BASE_URL) {
    showImageAnswer("The backend URL has not been configured yet. Deploy the backend, then add its HTTPS URL to API_BASE_URL in app.js.");
    return;
  }

  $("analyzeBtn").disabled = true;
  showImageAnswer("ECHO is analysing the image...");

  try {
    const imageData = await fileToDataURL(selectedImage);

    const response = await fetch(`${API_BASE_URL}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        image_data: imageData,
        language: languageSelect.value,
        detected_objects: detectedObjects.map(item => item.class)
      })
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Image analysis failed.");

    showImageAnswer(data.answer);
    speak(data.answer);
  } catch (error) {
    showImageAnswer(`Error: ${error.message}`);
  } finally {
    $("analyzeBtn").disabled = false;
  }
});

function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.readAsDataURL(file);
  });
}

function showImageAnswer(text) {
  const box = $("imageAnswer");
  box.hidden = false;
  box.textContent = text;
}

// Chat
function addMessage(text, sender) {
  const message = document.createElement("div");
  message.className = `message ${sender === "user" ? "user-message" : "echo-message"}`;

  const name = document.createElement("strong");
  name.textContent = sender === "user" ? "YOU" : "ECHO";

  const paragraph = document.createElement("p");
  paragraph.textContent = text;

  message.append(name, paragraph);
  $("chatMessages").appendChild(message);
  $("chatMessages").scrollTop = $("chatMessages").scrollHeight;
}

async function sendMessage() {
  const input = $("chatInput");
  const message = input.value.trim();

  if (!message) return;

  if (!API_BASE_URL) {
    addMessage(message, "user");
    addMessage("The backend is not connected yet. Once it is deployed and API_BASE_URL is configured, I can answer using the AI service.", "echo");
    input.value = "";
    return;
  }

  addMessage(message, "user");
  input.value = "";
  $("sendBtn").disabled = true;

  try {
    const response = await fetch(`${API_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        language: languageSelect.value,
        history: chatHistory.slice(-8)
      })
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Chat request failed.");

    addMessage(data.answer, "echo");
    chatHistory.push(
      { role: "user", content: message },
      { role: "assistant", content: data.answer }
    );

    speak(data.answer);
  } catch (error) {
    addMessage(`I couldn't connect: ${error.message}`, "echo");
  } finally {
    $("sendBtn").disabled = false;
  }
}

$("sendBtn").addEventListener("click", sendMessage);

$("chatInput").addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});

// Voice input (browser support varies)
$("voiceBtn").addEventListener("click", () => {
  const SpeechRecognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    addMessage("Voice input is not supported in this browser. Try a supported browser.", "echo");
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = {
    English: "en-US",
    Nepali: "ne-NP",
    Hindi: "hi-IN"
  }[languageSelect.value];

  recognition.onresult = event => {
    $("chatInput").value = event.results[0][0].transcript;
  };

  recognition.onerror = () => addMessage("Voice input was unavailable. Please try typing.", "echo");
  recognition.start();
});

// Voice output
function speak(text) {
  if ($("voiceOutput").value === "off") return;
  if (!("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = {
    English: "en-US",
    Nepali: "ne-NP",
    Hindi: "hi-IN"
  }[languageSelect.value];

  window.speechSynthesis.speak(utterance);
}

// Register offline app shell
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(error => {
      console.warn("Service worker registration failed:", error);
    });
  });
}