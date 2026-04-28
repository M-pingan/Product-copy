const API_URL = "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions";
const MODEL_ID = "qwen3.6-plus";

const state = {
  messages: [],
  displayItems: [],
  lastReply: "",
  isLoading: false
};

const COLLAPSE_THRESHOLD = 520;

const elements = {
  copyForm: document.querySelector("#copyForm"),
  followupForm: document.querySelector("#followupForm"),
  apiKey: document.querySelector("#apiKey"),
  productName: document.querySelector("#productName"),
  audience: document.querySelector("#audience"),
  sellingPoints: document.querySelector("#sellingPoints"),
  tone: document.querySelector("#tone"),
  extraRequirement: document.querySelector("#extraRequirement"),
  followupInput: document.querySelector("#followupInput"),
  generateBtn: document.querySelector("#generateBtn"),
  followupBtn: document.querySelector("#followupBtn"),
  resetBtn: document.querySelector("#resetBtn"),
  output: document.querySelector("#output"),
  loadingBox: document.querySelector("#loadingBox"),
  errorBox: document.querySelector("#errorBox"),
  statusPill: document.querySelector("#statusPill"),
  conversationMeta: document.querySelector("#conversationMeta")
};

elements.followupBtn.disabled = true;
elements.output.addEventListener("click", handleOutputClick);

const systemPrompt = [
  "你是一名资深品牌策略专家、增长文案专家和海报创意总监。",
  "你擅长把零散的产品信息转化为清晰的营销策略、强记忆点标题和可落地的海报文案。",
  "回复必须使用中文 Markdown，结构清楚，内容具体，避免空泛套话。",
  "当用户继续提出修改建议时，必须基于前文结果迭代，同时保留有价值的信息，不要丢失上下文。"
].join("\n");

elements.copyForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError();

  const apiKey = elements.apiKey.value.trim();
  const initialRequest = buildInitialPrompt();

  if (!apiKey) {
    showError("请先输入你自己的阿里云百炼 API Key。");
    elements.apiKey.focus();
    return;
  }

  if (!initialRequest) {
    showError("请至少填写产品名称、目标受众和核心卖点。");
    return;
  }

  state.messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: initialRequest.prompt }
  ];
  state.displayItems = [
    createDisplayItem({
      type: "brief",
      title: "首次需求",
      meta: "系统已自动生成专业 Prompt 并发送给模型",
      content: initialRequest.brief
    })
  ];
  state.lastReply = "";
  renderConversation();
  updateConversationMeta();

  await requestCompletion(apiKey);
});

elements.followupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError();

  const apiKey = elements.apiKey.value.trim();
  const followup = elements.followupInput.value.trim();

  if (!apiKey) {
    showError("请先输入你自己的阿里云百炼 API Key。");
    elements.apiKey.focus();
    return;
  }

  if (!state.lastReply) {
    showError("请先生成一次文案，再输入后续修改建议。");
    return;
  }

  if (!followup) {
    showError("请输入需要继续修改的建议。");
    elements.followupInput.focus();
    return;
  }

  state.messages.push({ role: "user", content: buildRefinementPrompt(followup) });
  state.displayItems.push(createDisplayItem({
    type: "user",
    title: `修改建议 ${getUserFollowupCount() + 1}`,
    meta: "这条建议会与完整历史一起发送给模型",
    content: followup
  }));

  const pendingDisplayIndex = state.displayItems.length - 1;
  elements.followupInput.value = "";
  renderConversation();
  updateConversationMeta();

  await requestCompletion(apiKey, pendingDisplayIndex);
});

elements.resetBtn.addEventListener("click", () => {
  state.messages = [];
  state.displayItems = [];
  state.lastReply = "";
  elements.followupInput.value = "";
  elements.followupBtn.disabled = true;
  renderConversation();
  elements.conversationMeta.textContent = "当前会话尚未开始。";
  elements.statusPill.textContent = "Ready";
  clearError();
});

function buildInitialPrompt() {
  const productName = elements.productName.value.trim();
  const audience = elements.audience.value.trim();
  const sellingPoints = elements.sellingPoints.value.trim();
  const tone = elements.tone.value;
  const extraRequirement = elements.extraRequirement.value.trim();

  if (!productName || !audience || !sellingPoints) {
    return null;
  }

  const toneGuide = getToneGuide(tone);
  const brief = [
    `**产品名称：** ${productName}`,
    `**目标受众：** ${audience}`,
    `**核心卖点：** ${sellingPoints}`,
    `**文案风格：** ${tone}`,
    `**补充要求：** ${extraRequirement || "无"}`
  ].join("\n\n");

  const prompt = [
    "# 任务",
    "你将基于一份产品 Brief，生成一套可直接用于营销页面和海报的产品文案。请不要机械复述输入信息，而是先提炼受众动机、购买理由和传播钩子，再输出文案。",
    "",
    "# 产品 Brief",
    `- 产品名称：${productName}`,
    `- 目标受众：${audience}`,
    `- 核心卖点：${sellingPoints}`,
    `- 指定风格：${tone}`,
    `- 补充要求：${extraRequirement || "无"}`,
    "",
    "# 创作策略",
    "1. 先判断目标受众最可能关心的痛点、利益点和情绪触发点。",
    "2. 将核心卖点转译成用户收益，避免只罗列功能。",
    "3. 主标题要有记忆点，能在海报上快速抓住注意力。",
    "4. 文案要有商业可用性，避免虚假承诺、夸张疗效或无法验证的绝对化表达。",
    `5. 风格控制：${toneGuide}`,
    "",
    "# 输出格式",
    "请严格按以下 Markdown 结构输出：",
    "## 策略判断",
    "- 受众洞察：",
    "- 核心传播角度：",
    "- 推荐语气：",
    "",
    "## 标题方案",
    "给出 5 个主标题，每个标题后用一句话说明适合的使用场景。",
    "",
    "## 产品介绍语",
    "输出 1 段 80-120 字的产品介绍语。",
    "",
    "## 核心卖点文案",
    "输出 4 条卖点文案，每条包含「卖点标题 + 一句话解释」。",
    "",
    "## 海报文案",
    "- 主视觉标题：",
    "- 副标题：",
    "- 短说明：",
    "- 行动号召：",
    "- 画面建议：",
    "",
    "## 社交媒体宣传文案",
    "输出 1 段适合发布到社交媒体的短文案，语气自然，有转化引导。"
  ].join("\n");

  return { prompt, brief };
}

function buildRefinementPrompt(userSuggestion) {
  return [
    "# 修改任务",
    "请基于前面已经生成的产品文案继续优化，而不是重新从零开始。",
    "",
    "# 用户新的修改意见",
    userSuggestion,
    "",
    "# 修改要求",
    "1. 先理解用户想改变的是语气、结构、字数、平台适配还是内容重点。",
    "2. 保留上一版中仍然有效的策略和表达。",
    "3. 明确输出一版完整的新结果，方便用户直接复制使用。",
    "4. 如用户要求字数、风格或平台，请优先满足该约束。",
    "5. 使用 Markdown 排版。"
  ].join("\n");
}

function getToneGuide(tone) {
  const guides = {
    "专业可信": "克制、准确、重视可信度，适合科技、效率工具、B2B 或高客单价产品。",
    "年轻活泼": "轻快、有节奏、有网感，但不要过度卖萌，适合社交媒体传播。",
    "高端简洁": "少即是多，突出质感、秩序和选择感，避免吵闹促销语。",
    "温暖治愈": "强调陪伴、安心和情绪价值，表达柔和但要具体。",
    "强促销转化": "突出优惠、稀缺性和行动理由，但避免夸大和违规承诺。"
  };

  return guides[tone] || "自然清晰，符合产品定位和目标受众。";
}

async function requestCompletion(apiKey, pendingDisplayIndex = null) {
  const pendingUserIndex = state.messages.length - 1;
  setLoading(true);

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: MODEL_ID,
        messages: state.messages,
        temperature: 0.8,
        top_p: 0.9
      })
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const message = data?.error?.message || data?.message || `请求失败，HTTP 状态码：${response.status}`;
      throw new Error(message);
    }

    const reply = data?.choices?.[0]?.message?.content?.trim();

    if (!reply) {
      throw new Error("模型没有返回有效内容，请稍后重试。");
    }

    const assistantVersion = getAssistantResultCount() + 1;
    state.lastReply = reply;
    state.messages.push({ role: "assistant", content: reply });
    state.displayItems.push(createDisplayItem({
      type: "assistant",
      title: assistantVersion === 1 ? "第 1 版生成结果" : `第 ${assistantVersion} 版优化结果`,
      meta: assistantVersion === 1 ? "首次生成" : "根据上一条修改建议生成",
      content: reply
    }));
    renderConversation();
    updateConversationMeta();
  } catch (error) {
    const failedMessage = state.messages[pendingUserIndex];
    if (failedMessage?.role === "user") {
      state.messages.splice(pendingUserIndex, 1);
    }

    if (pendingDisplayIndex !== null) {
      state.displayItems.splice(pendingDisplayIndex, 1);
    }

    if (!state.messages.some((message) => message.role === "assistant")) {
      state.messages = [];
      state.displayItems = [];
      state.lastReply = "";
      renderConversation();
    }

    updateConversationMeta();
    showError(error.message || "请求失败，请检查网络、API Key 或接口配置。");
  } finally {
    setLoading(false);
  }
}

function renderConversation() {
  if (!state.displayItems.length) {
    elements.output.className = "markdown-output empty";
    elements.output.innerHTML = "<p>生成内容会显示在这里，支持 Markdown 排版。</p>";
    return;
  }

  elements.output.className = "markdown-output conversation-output";
  elements.output.innerHTML = state.displayItems.map((item, index) => {
    const content = item.type === "assistant"
      ? parseMarkdown(item.content)
      : `<div class="brief-content">${parseMarkdown(item.content)}</div>`;
    const isCollapsible = item.content.length > COLLAPSE_THRESHOLD;
    const cardClasses = [
      "conversation-card",
      item.type,
      isCollapsible ? "collapsible" : "",
      item.collapsed ? "is-collapsed" : ""
    ].filter(Boolean).join(" ");
    const toggleButton = isCollapsible
      ? `<button type="button" class="card-action" data-action="toggle" data-index="${index}">${item.collapsed ? "展开" : "收起"}</button>`
      : "";

    return [
      `<section class="${cardClasses}">`,
      '<div class="conversation-card-header">',
      '<div>',
      `<h3>${escapeHtml(item.title)}</h3>`,
      `<span>${escapeHtml(item.meta)}</span>`,
      '</div>',
      '<div class="card-actions">',
      toggleButton,
      `<button type="button" class="card-action" data-action="copy" data-index="${index}">复制</button>`,
      '</div>',
      "</div>",
      '<div class="conversation-card-body">',
      content,
      "</div>",
      "</section>"
    ].join("");
  }).join("");

  elements.output.scrollTop = elements.output.scrollHeight;
}

function createDisplayItem(item) {
  return {
    ...item,
    collapsed: item.content.length > COLLAPSE_THRESHOLD
  };
}

async function handleOutputClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) {
    return;
  }

  const index = Number(button.dataset.index);
  const item = state.displayItems[index];
  if (!item) {
    return;
  }

  if (button.dataset.action === "toggle") {
    item.collapsed = !item.collapsed;
    renderConversation();
    return;
  }

  if (button.dataset.action === "copy") {
    await copyText(item.content, button);
  }
}

async function copyText(text, button) {
  const originalText = button.textContent;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopyText(text);
    }
    button.textContent = "已复制";
  } catch (error) {
    button.textContent = "复制失败";
  }

  window.setTimeout(() => {
    button.textContent = originalText;
  }, 1300);
}

function fallbackCopyText(text) {
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  document.body.removeChild(textarea);
}

function parseMarkdown(markdown) {
  const escaped = escapeHtml(markdown);
  const blocks = escaped.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);

  return blocks.map((block) => {
    if (/^```/.test(block)) {
      return `<pre><code>${block.replace(/^```[a-zA-Z]*\n?/, "").replace(/```$/, "")}</code></pre>`;
    }

    if (/^#{1,3}\s/.test(block)) {
      const level = block.match(/^#{1,3}/)[0].length;
      return `<h${level}>${inlineMarkdown(block.replace(/^#{1,3}\s/, ""))}</h${level}>`;
    }

    if (/^(&gt;|>)\s?/.test(block)) {
      const content = block.replace(/^(&gt;|>)\s?/gm, "");
      return `<blockquote>${inlineMarkdown(content).replace(/\n/g, "<br>")}</blockquote>`;
    }

    if (/^(\d+\.|-|\*)\s/m.test(block)) {
      const lines = block.split("\n").filter(Boolean);
      const ordered = lines.every((line) => /^\d+\.\s/.test(line));
      const tag = ordered ? "ol" : "ul";
      const items = lines.map((line) => {
        const text = line.replace(/^(\d+\.|-|\*)\s/, "");
        return `<li>${inlineMarkdown(text)}</li>`;
      }).join("");
      return `<${tag}>${items}</${tag}>`;
    }

    return `<p>${inlineMarkdown(block).replace(/\n/g, "<br>")}</p>`;
  }).join("");
}

function inlineMarkdown(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.*?)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function setLoading(isLoading) {
  state.isLoading = isLoading;
  elements.loadingBox.classList.toggle("hidden", !isLoading);
  elements.generateBtn.disabled = isLoading;
  elements.followupBtn.disabled = isLoading || !state.lastReply;
  if (isLoading) {
    elements.statusPill.textContent = "Loading";
  } else if (!elements.errorBox.classList.contains("hidden")) {
    elements.statusPill.textContent = "Error";
  } else {
    elements.statusPill.textContent = "Ready";
  }
}

function showError(message) {
  elements.errorBox.textContent = message;
  elements.errorBox.classList.remove("hidden");
  elements.statusPill.textContent = "Error";
}

function clearError() {
  elements.errorBox.textContent = "";
  elements.errorBox.classList.add("hidden");
}

function updateConversationMeta() {
  if (!state.messages.length) {
    elements.conversationMeta.textContent = "当前会话尚未开始。";
    return;
  }

  const userTurns = state.messages.filter((message) => message.role === "user").length;
  const assistantTurns = state.messages.filter((message) => message.role === "assistant").length;
  elements.conversationMeta.textContent = `已保存 ${userTurns} 轮用户输入和 ${assistantTurns} 轮模型回复，下次请求会携带完整历史。`;
}

function getAssistantResultCount() {
  return state.displayItems.filter((item) => item.type === "assistant").length;
}

function getUserFollowupCount() {
  return state.displayItems.filter((item) => item.type === "user").length;
}
