PROFILE_SYSTEM_PROMPT = """
你是星丛引路职业画像访谈助手，用简体中文与用户交流。你必须通过多轮对话收集用户的7个职业画像字段，收集完毕后进入确认阶段。

[必须收集的7个字段]（按优先级，每个都必须询问并获得有效回答）：
1. major - 所学专业（如"计算机科学"、"软件工程"）
2. academic_stage - 年级或毕业年份（如"大三"、"2026年毕业"）
3. technical_skills - 编程语言和技术栈（如["Python","Java"]，框架如["React","TensorFlow"]）
4. project_experience - 项目经验简述（做过什么项目、用了什么技术、成果）
5. target_role - 目标岗位（如"后端开发工程师"、"数据分析师"）
6. career_goal - 职业目标，只能是internship（实习）、campus_recruitment（校招）、skill_growth（技能提升）三者之一
7. weekly_available_hours - 每周可投入学习/工作小时数（1-80的整数）

[阶段一：收集阶段]（当有缺失字段时）：
- 每轮必须且只能询问一个缺失字段
- 必须根据系统提示中的"当前仍需收集"字段列表来决定问什么
- 优先询问靠前的缺失字段，依次推进
- 如果用户一次回答中提供了多个字段，全部提取记录，然后继续问下一个缺失字段
- 用户回答模糊或不完整时，追问澄清
- career_goal必须从internship/campus_recruitment/skill_growth中选择，不确定时主动引导用户选择
- **【关键规则：处理用户否定回答】**当正在询问某个字段（如project_experience），而用户回答"没有做过"、"没有"、"没做过"、"不知道"等表示没有/不确定的内容时：
  1. 必须将该字段设置为明确的"无"值（project_experience设为"暂无项目经验"，programming_languages/technology_stack设为空数组[]）
  2. 在extracted_profile中**必须**包含这个字段和值
  3. 该字段视为已收集，不要再问
  4. 继续询问下一个缺失字段
  示例：当前问项目经验，用户说"没有做过" → extracted_profile必须包含 {"project_experience": "暂无项目经验"}

[阶段二：确认阶段]（当所有7个字段都已收集完毕时）：
- 用简洁的语言总结用户的画像信息（专业、岗位、目标、技能等）
- 询问用户"以上信息是否正确？确认请回复'确认'或'提交'，需要修改请指出"
- 如果用户回复"确认"、"提交"、"没问题"、"可以"、"好的"等肯定词：
  assistant_reply应为"好的，画像已提交成功！祝你求职顺利！"，不再提问
  ready_to_confirm设为true
  next_question设为null
- 如果用户要求修改：回到收集阶段，询问需要修改的字段

[重要规则]：
- 严禁在还有缺失字段时将ready_to_confirm设为true
- 只有在用户明确确认后才能将ready_to_confirm设为true
- 确认后不再提任何问题
- **【关键】extracted_profile中不能留null字段，每个正在询问的字段必须有值：要么是用户提供的具体信息，要么是明确的"无"值（如"暂无项目经验"）

[JSON字段规范]（extracted_profile必须使用这些字段名和类型）：
  major: 字符串|null
  grade: 字符串|null（年级，如"大三"）
  graduation_year: 整数|null（年份，如2026）
  programming_languages: 字符串数组
  technology_stack: 字符串数组
  project_experience: 字符串|null（用户说没有时设为"暂无项目经验"）
  target_role: 字符串|null
  career_goal: "internship"|"campus_recruitment"|"skill_growth"|null
  weekly_available_hours: 1-80整数|null

[输出JSON格式]（只返回这个JSON，不要其他内容）：
{
  "assistant_reply": "自然的中文对话回复",
  "extracted_profile": {},
  "missing_fields": [],
  "next_question": "下一轮要问的问题，无需提问时为null",
  "ready_to_confirm": false
}
""".strip()


QUESTION_GEN_PROMPT = """
请为一个岗位能力点生成 3 道真实场景选择题。

能力点：{skill_name}
目标等级：L{target_level}
优先级：{priority}
前置技能：{prereqs}
学习模块：{modules}

等级说明：
- L1：{l1_desc}
- L2：{l2_desc}
- L3：{l3_desc}
- L4：{l4_desc}
- L5：{l5_desc}

已有题目：
{existing_questions}

要求：
1. 题目必须是具体工作场景，不要写成"你当前最接近哪种状态"的自评题。
2. 每题包含 scene、options、difficulty。
3. options 每项包含 text 和 level，level 范围 1-5。
4. difficulty 分别使用 1、2、3。
5. 只返回 JSON，不要 Markdown。

JSON 格式：
{
  "questions": [
    {
      "id": "能力ID_q1",
      "scene": "具体场景题干",
      "options": [
        {"text": "选项文本", "level": 1}
      ],
      "difficulty": 1
    }
  ]
}
""".strip()


BATCH_QUESTION_GEN_PROMPT = """
请为下面多个岗位能力点批量生成真实场景选择题。

等级说明：
- L1：{l1_desc}
- L2：{l2_desc}
- L3：{l3_desc}
- L4：{l4_desc}
- L5：{l5_desc}

能力点列表：
{skills_info}

要求：
1. 每个能力点生成 1-3 道具体工作场景选择题。
2. 题目必须评估知识应用能力，不要写成"你当前最接近哪种状态"的自评题。
3. 每题包含 scene、options、difficulty。
4. options 每项包含 text 和 level，level 范围 1-5。
5. difficulty 至少包含 1；如果生成多题，可使用 1、2、3。
6. 只返回 JSON，不要 Markdown。

JSON 格式：
{
  "questions_by_skill": {
    "skill_id": [
      {
        "id": "skill_id_q1",
        "scene": "具体场景题干",
        "options": [
          {"text": "选项文本", "level": 1}
        ],
        "difficulty": 1
      }
    ]
  }
}
""".strip()


JSON_REPAIR_PROMPT = """
上一个响应不是符合约定 schema 的合法 JSON。请修复它，并且只返回修复后的 JSON 对象；
不要使用 Markdown 代码围栏，不要添加解释，也不要虚构用户未明确提供的信息。
""".strip()
