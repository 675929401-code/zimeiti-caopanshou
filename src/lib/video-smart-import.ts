// Preserve natural language, even when it includes terms used as field labels.
function cleanVideoPaste(raw: string) {
  return raw.replace(/\r\n?/g, "\n")
    .replace(/^[ \t]*(?:一键复制|复制代码|复制提示词|复制|\[复制\]|点击复制)[ \t]*$/gm, "")
    .replace(/^:::(?:prompt|text|copy|视频提示词|文生视频)[ \t]*$/gm, "")
    .replace(/^(?::::|~~~\w*|={3,}|━{3,})[ \t]*$/gm, "")
    .trim();
}

function cleanPrompt(text: string) {
  return cleanVideoPaste(text).replace(/^```\w*\n?/, "").replace(/\n?```$/, "").trim();
}

const mainLabel = /^(?:文生视频提示词|视频提示词|提示词|Prompt|Text)[ \t]*(?:[：:][ \t]*|$)/i;
const fieldLine = /^(?:镜头说明|镜头运动|运镜说明|运镜|镜头|Camera(?: Movement| Motion)?|反向提示词|负向提示词|副向提醒|Negative(?: Prompt)?|总时长|视频时长|时长|Duration)[ \t]*(?:[：:]|$)/i;
const durationLine = /^(?:(?:总时长|视频时长|时长|Duration)[ \t]*[：:]?[ \t]*(\d+)[ \t]*(?:秒|s)?|(\d+)[ \t]*(?:秒|s))$/i;

function parseStructuredBlock(block: string): ParsedSegment {
  const body = cleanPrompt(block);
  const lines: string[] = [];
  let duration: number | null = null;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    const match = line.match(durationLine);
    if (match && duration === null && Number(match[1] || match[2]) > 0) {
      duration = Number(match[1] || match[2]);
      continue;
    }
    // Camera instructions and explicitly negative constraints must remain
    // visible in the one editable prompt. Never overwrite earlier lines.
    const value = line.replace(mainLabel, "");
    if (value) lines.push(value);
  }
  return { prompt: lines.join("\n") || body, duration, theme: "", camera: "", negativePrompt: "" };
}

interface ParsedSegment {
  prompt: string;          // 主提示词
  negativePrompt: string;  // 副向提醒/反向提示词
  camera: string;          // 镜头说明
  duration: number | null; // 总时长（秒）
  theme: string;           // 段落主题（从【】提取）
}

export function parseVideoImport(rawText: string): ParsedSegment[] {
  const text = cleanVideoPaste(rawText);
  if (!text) return [];
  const segments: ParsedSegment[] = [];
  // ── Strategy 1: "第N段:【主题】" 格式（最结构化）──
  const segWithThemeRegex = /^[ \t]*第\s*(\d+)\s*段\s*[：:]\s*【([^】]+)】/gm;
  const segWithThemeMatches = [...text.matchAll(segWithThemeRegex)];
  if (segWithThemeMatches.length >= 1) {
    for (let i = 0; i < segWithThemeMatches.length; i++) {
      const match = segWithThemeMatches[i];
      const rawTheme = match[2].trim();
      const themeM = rawTheme.match(/^([^，。？！,.\?!]+)/);
      const theme = themeM ? themeM[1].trim() : rawTheme.slice(0, 20);

      const start = match.index! + match[0].length;
      const end = i + 1 < segWithThemeMatches.length ? segWithThemeMatches[i + 1].index! : text.length;
      const block = text.slice(start, end);
      const parsed = parseStructuredBlock(block);
      parsed.theme = theme;
      segments.push(parsed);
    }
  }

  if (segments.length) return segments;

  // ═══════════════════════════════════════════════════════
  // Strategy -2: 代码块优先 + 镜头分割（万能文生视频策略）
  //
  // 核心洞察：所有文生视频智能体的共同点是——
  //   1. 最终提示词包裹在代码块（```）中
  //   2. 代码块内按"镜头一/镜头二/分镜头1/Shot 1"等标记分割
  //   3. 代码块外的内容（分析/说明/标题）是噪声，不应导入
  //
  // 此策略优先级最高：先提取代码块内容，再按镜头分割
  // 适用于：3D多模态动画提示词导演、3D文生适配专家、3D文生视频专家B
  //   以及未来任何遵循"代码块+镜头"格式的文生视频智能体
  //
  // 两种来源：
  //   A) 从聊天推送来的纯代码块内容（已被extractAllStructuredPrompts提取，无```围栏）
  //   B) 用户手动粘贴的完整内容（含```围栏）
  // ═══════════════════════════════════════════════════════
  const codeBlockRegex = /```[\w]*\n?([\s\S]*?)```/g;
  const codeBlockMatches = [...text.matchAll(codeBlockRegex)];

  // 判断是否含有代码块围栏
  let codeContent = "";
  if (codeBlockMatches.length >= 1) {
    // 来源B：有代码块围栏 → 提取代码块内容
    codeContent = codeBlockMatches
      .map(m => m[1].trim())
      .filter(Boolean)
      .join("\n\n");
  }

  // 检测纯文本中是否含有镜头/段落标记（来源A：从聊天推送来的无围栏内容）
  const hasShotMarkers = /(?:镜头\s*[一二三四五六七八九十\d]+|分镜头\s*[一二三四五六七八九十\d]+|Shot\s*\d+|Scene\s*\d+)/i.test(codeContent || text);
  const hasSegMarkers = /^[ \t]*(?:【?\s*段落\s*[\[【]?\s*\d+|段落\s*[\[【]?\s*\d+|第\s*\d+\s*段|Segment\s*\d+|Part\s*\d+)/im.test(codeContent || text);

  // 如果有代码块内容，或者纯文本中有镜头/段落标记（来源A），走此策略
  if (codeContent || (!codeBlockMatches.length && (hasShotMarkers || hasSegMarkers))) {
    // 使用代码块内容（如果有），否则使用原始文本（来源A）
    const workingContent = codeContent || text;

    // ⚠️ 核心规则：段落 > 镜头
    // 当内容同时包含"段落[N]"和"分镜头N"时，必须按段落拆分
    // 因为"分镜头"是段落内的子结构（一段视频包含多个分镜头），不能拆成独立卡片
    if (hasSegMarkers) {
      // 按段落拆分，每个段落 = 一个任务卡片（段落内的分镜头属于同一段）
      const segSplitRegex = /(?:^|\n)(?=(?:【?\s*段落\s*[\[【]?\s*\d+|段落\s*[\[【]?\s*\d+|第\s*\d+\s*段|Segment\s*\d+|Part\s*\d+))/gi;
      const segParts = workingContent.split(segSplitRegex).filter(p => p.trim());

      if (segParts.length >= 1) {
        for (let i = 0; i < segParts.length; i++) {
          const part = segParts[i].trim();
          const numMatch = part.match(/(?:【?\s*)?(?:段落|第|Segment|Part)\s*[\[【]?\s*(\d+)/i);

          // 提取段落主题
          let theme = "";
          const themeMatch = part.match(/(?:【?\s*)?(?:段落|第|Segment|Part)\s*[\[【]?\s*\d+\s*[\]】]?\s*[：:]\s*(.{2,40})/i);
          if (themeMatch) {
            theme = themeMatch[1].replace(/[，。；\n]/g, "").trim().slice(0, 25);
          }
          if (!theme) {
            const themeMatch2 = part.match(/(?:【?\s*)?(?:段落|第|Segment|Part)\s*[\[【]?\s*\d+\s*[\]】]?\s*最终文生视频Prompt\s*\n?\s*(.{2,40})/i);
            if (themeMatch2) {
              theme = themeMatch2[1].replace(/[，。；\n]/g, "").trim().slice(0, 25);
            }
          }

          // 提取时长
          let duration: number | null = null;
          const durMatch = part.match(/(?:总时长|视频时长|时长)\s*[：:]*\s*(\d+)\s*秒/i);
          if (durMatch) duration = parseInt(durMatch[1], 10);

          // 提取镜头说明
          let camera = "";
          const cameraMatch = part.match(/(?:固定镜头|静态镜头|推镜头|拉镜头|Medium shot|Wide shot)/i);
          if (cameraMatch) camera = cameraMatch[0];

          // 清理"段落[N]最终文生视频Prompt" / "【段落N】"标记行（保留内容）
          const cleanPart = part
            .replace(/^(?:【?\s*)?段落\s*[\[【]?\s*\d+\s*[\]】]?\s*(?:最终文生视频Prompt)?\s*\n?/i, "")
            .replace(/^【段落\s*\d+\s*】\s*\n?/i, "")
            .trim();

          if (cleanPart) {
            segments.push({
              prompt: cleanPrompt(cleanPart),
              negativePrompt: "",
              camera,
              duration,
              theme: theme || (numMatch ? `段落${numMatch[1]}` : `段落${i + 1}`),
            });
          }
        }
      }
    }

    // 只有在没有段落标记时，才按镜头拆分
    if (segments.length === 0 && hasShotMarkers) {
      // 在内容中查找镜头分割标记
      // 支持：镜头一/镜头二/镜头1/分镜头1/Shot 1/Scene 1/镜头一（0s-2s）
      const shotSplitRegex = /(?:^|\n)(?=(?:镜头\s*[一二三四五六七八九十\d]+|分镜头\s*\d+|Shot\s*\d+|Scene\s*\d+|分镜头\s*[一二三四五六七八九十]+))/gi;
      const shotParts = workingContent.split(shotSplitRegex).filter(p => p.trim());

      if (shotParts.length >= 2) {
        // 按镜头拆分，每个镜头 = 一个任务卡片
        for (let i = 0; i < shotParts.length; i++) {
          const part = shotParts[i].trim();
          // 提取主题：镜头一（0s-2s）：全景固定镜头... → 取描述部分
          let theme = "";
          const themeMatch = part.match(/^(?:镜头\s*[一二三四五六七八九十\d]+|分镜头\s*[一二三四五六七八九十\d]+|Shot\s*\d+|Scene\s*\d+)\s*[（(]?\s*[\d.\s]*s?\s*[-–—]*\s*[\d.\s]*s?\s*[）)]?\s*[：:]*\s*(.{2,30})/i);
          if (themeMatch) {
            theme = themeMatch[1].replace(/[，。；\n]/g, "").trim().slice(0, 25);
          }
          // 提取镜头编号作为默认主题
          if (!theme) {
            const numMatch = part.match(/^(?:镜头|分镜头|Shot|Scene)\s*([一二三四五六七八九十\d]+)/i);
            if (numMatch) theme = `镜头${numMatch[1]}`;
          }

          // 提取时长
          let duration: number | null = null;
          const camera = "";
          const durMatch = part.match(/(?:时长|duration)\s*[：:]*\s*(\d+)\s*秒/i);
          if (durMatch) duration = parseInt(durMatch[1], 10);
          // 从时间范围推算：镜头一（0s-2s）
          const timeRangeMatch = part.match(/[（(]\s*([\d.]+)\s*s?\s*[-–—]\s*([\d.]+)\s*s?\s*[）)]/);
          if (!duration && timeRangeMatch) {
            const s = parseFloat(timeRangeMatch[1]);
            const e = parseFloat(timeRangeMatch[2]);
            if (!isNaN(s) && !isNaN(e)) duration = Math.round((e - s) * 10) / 10;
          }

          if (part) {
            segments.push({
              prompt: cleanPrompt(part),
              negativePrompt: "",
              camera,
              duration,
              theme: theme || `镜头${i + 1}`,
            });
          }
        }
      }
    }

    // 如果以上都没匹配到，但确实有代码块内容 → 整块作为一个任务
    if (segments.length === 0 && codeContent && codeBlockMatches.length === 1) {
      segments.push({
        prompt: cleanPrompt(codeContent),
        negativePrompt: "",
        camera: "",
        duration: null,
        theme: "",
      });
    }

  }

  // ═══════════════════════════════════════════════════════
  // Strategy -1: "段落[N]最终文生视频Prompt" / "【段落N】" 格式
  // 3D文生视频智能体（专家A/B/适配专家）的标准输出格式
  // 每个「段落」= 一个任务卡片，段落内的镜头/分镜头都属于同一段
  // 绝不能按「分镜头N」拆分（分镜头是段落内的子结构，不是独立卡片）
  //
  // 输出结构（3D适配专家）：
  //   段落[1]：{原文案}           ← 标题行（轻量分析前）
  //   轻量分析：...               ← 分析内容（非prompt）
  //   段落[1]最终文生视频Prompt   ← prompt块标记
  //   :::prompt / 代码块          ← 实际prompt内容
  //
  // 解析策略：按段落号分组，同一段落号的多个标记合并为一个卡片
  // ═══════════════════════════════════════════════════════
  const duanluoRegex = /(?:段落\s*[\[【]\s*(\d+)\s*[\]】]\s*(最终文生视频Prompt)?|【段落\s*(\d+)\s*】)/gi;
  const duanluoMatches = [...text.matchAll(duanluoRegex)];

  if (segments.length === 0 && duanluoMatches.length >= 1) {
    // 按段落号分组，合并同一段落号的"标题+分析"和"最终Prompt"
    const segGroups: Map<number, { titleIdx: number; promptIdx: number; theme: string }> = new Map();

    for (let i = 0; i < duanluoMatches.length; i++) {
      const match = duanluoMatches[i];
      const segNum = parseInt(match[1] || match[3], 10);
      const isPromptMarker = !!match[2]; // "最终文生视频Prompt"

      if (!segGroups.has(segNum)) {
        segGroups.set(segNum, { titleIdx: -1, promptIdx: -1, theme: "" });
      }
      const group = segGroups.get(segNum)!;

      if (isPromptMarker) {
        group.promptIdx = i;
      } else {
        group.titleIdx = i;
        // 从标题行提取主题
        const start = match.index! + match[0].length;
        const end = i + 1 < duanluoMatches.length ? duanluoMatches[i + 1].index! : text.length;
        const block = text.slice(start, end);
        const themeLineMatch = block.match(/^\s*[：:]\s*(.{2,40})/);
        if (themeLineMatch) {
          group.theme = themeLineMatch[1].replace(/[，。；\n]/g, "").trim().slice(0, 25);
        }
        if (!group.theme) {
          // 【段落N】格式的主题在标记后面（去掉前导空白/换行后取首行）
          const trimmedBlock = block.trimStart();
          const afterMarker = trimmedBlock.match(/^(.{2,40}?)(?:\n|$)/);
          if (afterMarker) {
            group.theme = afterMarker[1].replace(/[，。；]/g, "").trim().slice(0, 25);
          }
        }
      }
    }

    // 按段落号顺序处理每个分组
    const sortedSegNums = [...segGroups.keys()].sort((a, b) => a - b);

    for (const segNum of sortedSegNums) {
      const group = segGroups.get(segNum)!;

      // 确定内容范围：从prompt标记开始，到下一个段落标记结束
      // 如果有prompt标记，用prompt标记的内容；否则用标题标记的内容
      const contentMatchIdx = group.promptIdx >= 0 ? group.promptIdx : group.titleIdx;
      const match = duanluoMatches[contentMatchIdx];
      const start = match.index! + match[0].length;
      const end = contentMatchIdx + 1 < duanluoMatches.length
        ? duanluoMatches[contentMatchIdx + 1].index!
        : text.length;
      const block = text.slice(start, end);

      let theme = group.theme;

      // 提取主题（备用方案）
      if (!theme) {
        const themeLineMatch = block.match(/^\s*[：:]\s*(.{2,40})/);
        if (themeLineMatch) {
          theme = themeLineMatch[1].replace(/[，。；\n]/g, "").trim().slice(0, 25);
        }
      }

      // 清除分析/轻量分析等非prompt内容
      // 段落块中可能包含"轻量分析："区域，只保留最终prompt
      let promptBlock = block;

      // 如果块内有"最终文生视频Prompt"后的内容，只取prompt部分
      const promptStartPatterns = [
        /(?:段落\s*[\[【]\s*\d+\s*[\]】]\s*最终文生视频Prompt)\s*\n/i,
        /ANIMATED VIDEO/i,
        /^(?:16:9|9:16|1:1|横屏|竖屏)/im,
      ];

      // 找到prompt正文起始位置（跳过"轻量分析"等非prompt内容）
      let promptStartIdx = -1;
      for (const pattern of promptStartPatterns) {
        pattern.lastIndex = 0;
        const m = pattern.exec(promptBlock);
        if (m) {
          promptStartIdx = m.index + m[0].length;
          if (pattern === promptStartPatterns[0]) {
            promptStartIdx = m.index + m[0].length;
          }
          break;
        }
      }

      if (promptStartIdx > 0) {
        const animMatch = /ANIMATED VIDEO/i.exec(promptBlock);
        if (animMatch) {
          const lineStart = promptBlock.lastIndexOf("\n", animMatch.index) + 1;
          promptBlock = promptBlock.slice(lineStart);
        } else {
          promptBlock = promptBlock.slice(promptStartIdx);
        }
      }

      // 清理代码块标记和文档容器标记
      promptBlock = promptBlock
        .replace(/^```\w*\n?/, "")
        .replace(/\n?```$/, "")
        .replace(/^:::(?:prompt|text|copy|视频提示词|文生视频)[^\n]*\n?/gm, "")
        .replace(/^:::\s*$/gm, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

      // 不再拆分负向提示词，整个 promptBlock 作为主提示词
      const mainPrompt = promptBlock;

      // 提取时长
      let duration: number | null = null;
      const durMatch = promptBlock.match(/(?:总时长|视频时长|时长)\s*[：:]*\s*(\d+)\s*秒/i);
      if (durMatch) {
        duration = parseInt(durMatch[1], 10);
      }

      // 提取镜头说明
      let camera = "";
      const cameraMatch = promptBlock.match(/(?:固定镜头|静态镜头|推镜头|拉镜头|Medium shot|Wide shot)/i);
      if (cameraMatch) {
        camera = cameraMatch[0];
      }

      if (mainPrompt) {
        segments.push({
          prompt: cleanPrompt(mainPrompt),
          negativePrompt: "",
          camera,
          duration,
          theme: theme || `段落${segNum}`,
        });
      }
    }

  }

  // ═══════════════════════════════════════════════════════
  // Strategy 0: "分镜头N" 格式 — 文生视频提示词的标准结构
  // 结构：一、基础风格  二、时长规则  三、分镜头详细设定  四、负向提示词
  // 每个分镜头 = 一个任务，基础风格 + 负向提示词共享到所有任务
  // 注意：此策略仅在没有段落级标记时生效，3D智能体的输出由Strategy -1处理
  // ═══════════════════════════════════════════════════════
  const shotRegex = /^[ \t]*分镜头\s*(\d+)/gim;
  const shotMatches = [...text.matchAll(shotRegex)];
  if (segments.length === 0 && shotMatches.length >= 1) {
    // 提取共享内容
    let baseStyle = "";   // 基础风格（一、的内容）
    let sharedRules = ""; // 时长与镜头规则（二、的内容）
    let sharedNegative = ""; // 负向提示词（四、的内容）
    let globalDuration: number | null = null;

    // 提取"一、基础风格"区域
    const styleRegex = /[一二三四五六七八九十]+[、.]\s*(?:基础风格|风格与规格|风格|基础设定|基础要求)/g;
    const styleMatch = styleRegex.exec(text);
    if (styleMatch) {
      const styleStart = styleMatch.index + styleMatch[0].length;
      // 截取到下一个"二、"标题之前
      const nextSectionRegex = /[一二三四五六七八九十]+[、.]\s*/g;
      nextSectionRegex.lastIndex = styleStart;
      const nextSection = nextSectionRegex.exec(text);
      const styleEnd = nextSection ? nextSection.index : text.length;
      baseStyle = text.slice(styleStart, styleEnd).trim();
    }

    // 提取"二、时长规则"区域
    const ruleRegex = /[一二三四五六七八九十]+[、.]\s*(?:整体时长|时长|镜头规则|时长与镜头|运镜规则)/g;
    const ruleMatch = ruleRegex.exec(text);
    if (ruleMatch) {
      const ruleStart = ruleMatch.index + ruleMatch[0].length;
      const nextSectionRegex2 = /[一二三四五六七八九十]+[、.]\s*/g;
      nextSectionRegex2.lastIndex = ruleStart;
      const nextSection2 = nextSectionRegex2.exec(text);
      const ruleEnd = nextSection2 ? nextSection2.index : text.length;
      sharedRules = text.slice(ruleStart, ruleEnd).trim();
      // 提取总时长
      const durMatch = sharedRules.match(/总时长\s*(\d+)\s*秒/);
      if (durMatch) globalDuration = parseInt(durMatch[1], 10);
    }

    // 提取"四、负向提示词"区域（可能在分镜头之后）
    const negRegex = /[一二三四五六七八九十]+[、.]\s*(?:负向提示词|反向提示词|Negative\s*Prompt|禁止出现的内容|副向提醒)/gi;
    // 找最后一个匹配（因为可能和分镜头区域的标记交叉）
    const negMatches = [...text.matchAll(negRegex)];
    if (negMatches.length > 0) {
      const lastNeg = negMatches[negMatches.length - 1];
      const negStart = lastNeg.index + lastNeg[0].length;
      // 截取到下一个"一~十、"标题之前，或到文本末尾
      const afterNegRegex = /[一二三四五六七八九十]+[、.]\s*/g;
      afterNegRegex.lastIndex = negStart;
      const afterNeg = afterNegRegex.exec(text);
      const negEnd = afterNeg ? afterNeg.index : text.length;
      sharedNegative = text.slice(negStart, negEnd).trim();
    }

    // 也检测代码块格式的负向提示词
    if (!sharedNegative) {
      const negBlockRegex = /(?:负向提示词|反向提示词|Negative\s*Prompt|禁止出现的内容)[\s\S]*?```([\s\S]*?)```/gi;
      const negBlockMatch = negBlockRegex.exec(text);
      if (negBlockMatch) {
        sharedNegative = negBlockMatch[1].trim();
      }
    }

    // 清理baseStyle中的代码块标记
    baseStyle = baseStyle.replace(/^```\w*\n?/, "").replace(/\n?```$/, "").trim();
    sharedNegative = sharedNegative.replace(/^```\w*\n?/, "").replace(/\n?```$/, "").trim();

    // 提取每个分镜头的内容
    for (let i = 0; i < shotMatches.length; i++) {
      const shotNum = parseInt(shotMatches[i][1], 10);
      const contentStart = shotMatches[i].index + shotMatches[i][0].length;
      // 截取到下一个分镜头标记之前，或到下一个"一~十、"章节标题之前
      let contentEnd = text.length;
      if (i + 1 < shotMatches.length) {
        contentEnd = shotMatches[i + 1].index;
      } else {
        // 最后一个分镜头：找下一个"一~十、"章节标题
        const nextChapRegex = /\n[一二三四五六七八九十]+[、.]\s*/g;
        nextChapRegex.lastIndex = contentStart;
        const nextChap = nextChapRegex.exec(text);
        if (nextChap && nextChap.index > contentStart) {
          contentEnd = nextChap.index;
        }
      }

      const shotContent = text.slice(contentStart, contentEnd).trim();
      // 提取主题：分镜头1（0s-2.5s）：全景，固定镜头... → 取时间范围后面的描述
      let theme = "";
      const themeMatch = shotContent.match(/^[（(]\s*[\d.]+\s*s?\s*[-–—]\s*[\d.]+\s*s?\s*[）)]\s*[：:]\s*(.{2,30})/);
      if (themeMatch) {
        theme = themeMatch[1].replace(/[，。；]/g, "").trim().slice(0, 20);
      }

      // 提取镜头说明
      let camera = "";
      const cameraMatch = shotContent.match(/(?:固定镜头|静态镜头|Static\s*camera|推镜头|拉镜头|摇镜头|移镜头|跟镜头|航拍|环绕|平移|变焦|手持|晃动)/i);
      if (cameraMatch) {
        camera = cameraMatch[0];
      }

      // 提取单镜头时长
      let shotDuration: number | null = null;
      const shotDurMatch = shotContent.match(/[（(]\s*([\d.]+)\s*s?\s*[-–—]\s*([\d.]+)\s*s?\s*[）)]/);
      if (shotDurMatch) {
        const start = parseFloat(shotDurMatch[1]);
        const end = parseFloat(shotDurMatch[2]);
        if (!isNaN(start) && !isNaN(end)) {
          shotDuration = Math.round((end - start) * 10) / 10;
        }
      }

      // 组装完整prompt：基础风格 + 镜头规则 + 本镜头描述 + 负向提示词
      let fullPrompt = "";
      if (baseStyle) fullPrompt += baseStyle;
      if (sharedRules) fullPrompt += (fullPrompt ? "\n" : "") + sharedRules;
      if (shotContent) fullPrompt += (fullPrompt ? "\n" : "") + shotContent;
      if (sharedNegative) fullPrompt += (fullPrompt ? "\n\n" : "") + "负向提示词：" + sharedNegative;

      segments.push({
        prompt: cleanPrompt(fullPrompt),
        negativePrompt: "",
        camera: camera,
        duration: shotDuration || globalDuration,
        theme: theme || `分镜头${shotNum}`,
      });
    }

  }

  // ── Strategy 2: "段落N"/"第N段" without 【】 ──
  if (segments.length === 0) {
    const segRegex = /^[ \t]*(?:第\s*(\d+)\s*段|段落\s*(\d+)|Segment\s*(\d+)|Part\s*(\d+)|Section\s*(\d+))/gim;
    const segMatches = [...text.matchAll(segRegex)];
    if (segMatches.length >= 1) {
      for (let i = 0; i < segMatches.length; i++) {

        const start = segMatches[i].index! + segMatches[i][0].length;
        const end = i + 1 < segMatches.length ? segMatches[i + 1].index! : text.length;
        const block = text.slice(start, end);
        const parsed = parseStructuredBlock(block);
        segments.push(parsed);
      }
    }
  }

  // ── Strategy 3: Numbered list (1. 2. 3. / 1、2、3、/ 一、二、三、)
  // 但排除文生视频的章节标题（一、基础风格 / 二、时长规则 / 四、负向提示词 等）
  if (segments.length === 0) {
    const sectionTitleKeywords = /(?:基础风格|风格与规格|风格|基础设定|基础要求|整体时长|时长|镜头规则|时长与镜头|运镜规则|负向提示词|反向提示词|Negative\s*Prompt|禁止出现的内容|副向提醒)/i;
    const numRegex = /^[ \t]*(?:\d+[ \t]*(?:[、)）]|\.(?!\d))|[一二三四五六七八九十]+[、)）])[ \t]*/gm;
    const numMatches = [...text.matchAll(numRegex)];
    // 过滤掉章节标题匹配
    const filteredMatches = numMatches.filter(m => {
      const afterText = text.slice(m.index! + m[0].length, m.index! + m[0].length + 30);
      return !sectionTitleKeywords.test(afterText);
    });
    if (filteredMatches.length >= 2) {
      for (let i = 0; i < filteredMatches.length; i++) {
        const start = filteredMatches[i].index! + filteredMatches[i][0].length;
        const end = i + 1 < filteredMatches.length ? filteredMatches[i + 1].index! : text.length;
        const block = text.slice(start, end);
        const parsed = parseStructuredBlock(block);
        if (parsed.prompt.length > 0) segments.push(parsed);
      }
    }
  }

  // ── Strategy 4: Markdown table ──
  if (segments.length === 0) {
    const rows = text.split("\n").map(line => line.trim()).filter(line => /^\|.*\|.*\|$/.test(line))
      .map(line => line.slice(1, -1).split("|").map(cell => cell.trim()));
    if (rows.length >= 3 && rows[1].every(cell => /^:?-{2,}:?$/.test(cell))) {
      const column = rows[0].findIndex(cell => /^(?:视频提示词|提示词|画面|Prompt)$/i.test(cell));
      for (const cells of rows.slice(2)) {
        const content = cells[column < 0 ? cells.length - 1 : column];
        if (content) {
          segments.push({ prompt: content, negativePrompt: "", camera: "", duration: null, theme: "" });
        }
      }
    }
  }

  // ── Strategy 5: Code blocks ──
  if (segments.length === 0) {
    const codeBlocks = text.match(/```[\s\S]*?```/g);
    if (codeBlocks && codeBlocks.length >= 2) {
      for (const b of codeBlocks) {
        const content = b.replace(/^```\w*\n?/, "").replace(/\n?```$/, "").trim();
          if (content) {
          segments.push({ prompt: content, negativePrompt: "", camera: "", duration: null, theme: "" });
        }
      }
    }
  }


  if (segments.length) return segments;

  // Explicit prompt headings split blocks. Other labels are part of their
  // prompt, including when a blank line precedes a camera instruction.
  const lines = text.split("\n").map(line => line.trim()).filter(Boolean);
  const structured = lines.some(line => mainLabel.test(line) || fieldLine.test(line) || durationLine.test(line));
  if (structured) {
    const groups: string[][] = [];
    let group: string[] = [];
    let hasPrompt = false;
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const start = mainLabel.test(line);
      if (start && hasPrompt) {
        groups.push(group);
        group = [];
      }
      group.push(line);
      if (start) hasPrompt = true;
    }
    if (group.length) groups.push(group);
    if (hasPrompt) return groups.map(lines => parseStructuredBlock(lines.join("\n")));
  }

  const paragraphs = text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
  return (paragraphs.length > 1 || structured ? paragraphs : lines).map(parseStructuredBlock);
}
