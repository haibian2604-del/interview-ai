import type { QuestionStage } from "./real-mode";

export const FOLLOWUP_THRESHOLD = 0.65;

export const DIMENSIONS = ["relevance", "depth", "structure", "communication"] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const RUBRIC: Record<Dimension, string> = {
  relevance: "相关性：回答是否切题，是否回应了问题的核心考察点",
  depth: "深度：是否用具体依据支持判断，按本题考察范围评价",
  structure: "结构化：是否条理清晰，有论点有论据",
  communication: "沟通：表达是否简洁准确、术语使用是否得当",
};

// 单场对话无法验证履历真假，也不足以断定未展示的能力。
const unsupported =
  /(?:经历|经验|履历|简历|项目|成果|业绩|数据|背景|陈述|描述).{0,10}(?:真实|属实|造假|虚构|伪造|可信度高|可信可靠)|(?:确实|证明|证实|确认|核实了|肯定|显然).{0,10}(?:参与|做过|负责过|亲历|具备|掌握|胜任)|(?:没有|缺乏|不具备|毫无|不懂|未掌握|无法胜任).{0,8}(?:能力|经验|基础|知识|技能|岗位)|(?:候选人|你)(?:不会|不懂|无法|不具备|未掌握|不掌握|缺乏)|(?:真实|扎实)的(?:工作|项目|岗位)经历|(?:无法|不能|没有|不具备|缺乏|不会).{0,6}(?:独立完成|胜任|掌握|处理复杂)|(?:亲自|实际)做过|履历可信/;
export function boundedFeedback(text: string) {
  return text
    .split(/(?<=[。！？；\n])/)
    .filter((line) => !unsupported.test(line))
    .join("")
    .trim();
}

export const criteria = {
  opening: "自我介绍：看岗位相关性、职责概述和表达重点，不要求技术细节或量化成果。",
  experience: "经历概述：看个人职责、团队边界和具体贡献，不把团队决策归为个人。",
  project:
    "项目经历：看个人行动、决策依据、验证方式与结果归因。用 STAR 辅助检查背景、任务、行动、结果。",
  skill: "技术原理：优先看结论正确性、机制、适用条件和反例。结构看因果推理，不要求讲项目故事。",
  design:
    "场景设计：看约束识别、方案比较、取舍理由、失败路径与一致性边界。允许合理假设，不要求真实上线结果。",
  behavioral: "行为题：用 STAR 看具体情境、个人任务、行动与结果，重点核实沟通过程、反馈与复盘。",
};

export function assessment(
  q: { type: string; skillTag: string; content: string },
  stage?: QuestionStage,
): keyof typeof criteria {
  if (stage) return stage === "deep" ? "project" : stage === "core" ? "skill" : stage;
  if (/自我介绍/.test(q.skillTag)) return "opening";
  if (/场景设计|系统设计|架构设计|方案设计/.test(q.skillTag) || /^(假设|设想|假如)/.test(q.content))
    return "design";
  return q.type === "project" || q.type === "behavioral" ? q.type : "skill";
}
export function usesStar(kind: keyof typeof criteria) {
  return kind === "project" || kind === "behavioral";
}
