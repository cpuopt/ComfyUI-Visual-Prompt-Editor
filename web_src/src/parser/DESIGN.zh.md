# 提示词片段与格式化

[English](./DESIGN.md)

## 概述

解析器在分类片段的同时保留原文。格式化和范围命令返回新文本，由编辑器应用。

## 接口

- 传入原文和规范化的词典键集合，得到 `rawText`、`spans` 和 `tagBlocks`。查词时转小写、还原转义括号，并将下划线及连续空白归并为空格。 [cst.ts:parsePromptCst] [cst.ts:normalizeTagKey]
- 光标查找包含右端点，也允许片段后只隔空格或制表符。扩选要求选区精确匹配词典片段，且存在更大的所属标签块。 [cst.ts:findActiveSpanAtPos] [cst.ts:expandSelectionRange]
- 格式化统一换行、合并连续空行，并将标签组和句子组分行。默认在标签分隔逗号后加空格。逐句换行函数强制开启 `splitSentencesToLines`。`wrapLongLines` 复用同一套 CST 行分组骨架，按视觉列宽（`visualColWidth`，CJK/全角计 2、ASCII 计 1）在超长标签行的逗号处插入真实 `\n`，并将多句自然语言行按 CST 句子边界拆为每句一行，不从单句中间切断，同时保留空行与跨行 `/* ... */` 注释。 [formatter.ts:formatPromptText] [formatter.ts:formatNaturalLanguageOneSentencePerLine] [formatter.ts:wrapLongLines] [formatter.ts:visualColWidth]

## 不变量

- 按半角或全角逗号分隔标签时会考虑转义、括号深度和行内注释。断句跳过小数点和连续句点。只有标签组内相邻的 `DICT_TAG` 共用同一块，`UNKNOWN_TAG` 和 `MUTE_BLOCK` 会截断该块。 [cst.ts:splitTopLevelCommas] [cst.ts:splitSentencesInLine] [cst.ts:parsePromptCst]
- 显式数字权重优先于每层乘以 1.1 的隐式权重。调整时保留一位小数，限制在 0.1 至 3.0，等于 1.0 时去掉外壳。静音会先移除内部注释定界符再包裹文本，可能改变间距。 [cst.ts:unwrapWeightShell] [cst.ts:adjustWeight] [cst.ts:toggleInlineMute]

## 副作用

- 范围命令返回 `{ text, newRange }`，切片不含结束位置。格式化返回字符串。历史记录与持久化由调用方处理。 [cst.ts:adjustWeight] [cst.ts:toggleInlineMute] [formatter.ts:formatPromptText]

## 验证

在 `web_src` 运行 `npm test` 和 `npm run typecheck`。检查图文描述与标签混排、转义逗号和权重回到 1.0 的情况。
