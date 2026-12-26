import "reflect-metadata";

import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { SkillLoaderService } from "../dist/modules/skills/skill-loader.service.js";

function makeSkillsDir(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "semse-skills-test-"));
  for (const [name, content] of Object.entries(files)) {
    const skillDir = path.join(dir, name);
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), content, "utf-8");
  }
  return dir;
}

function loadFrom(dir: string): SkillLoaderService {
  const previous = process.env.SEMSE_SKILLS_DIR;
  process.env.SEMSE_SKILLS_DIR = dir;
  try {
    const loader = new SkillLoaderService();
    loader.reload();
    return loader;
  } finally {
    if (previous === undefined) delete process.env.SEMSE_SKILLS_DIR;
    else process.env.SEMSE_SKILLS_DIR = previous;
  }
}

// Regression test for the pre-existing bug this parser rewrite fixes: the old
// parser flattened `metadata.semse.*` up into `metadata` directly, leaving
// `frontmatter.metadata.semse` as an empty string — so `semse.tags` resolved
// to `undefined` and every skill loaded with empty tags/intents/related_skills
// regardless of what its frontmatter declared.
test("skill-loader: reads tags/intents/related_skills nested under metadata.semse", () => {
  const dir = makeSkillsDir({
    "gestion-proyectos": `---
name: gestion-proyectos
description: "Gestión de proyectos"
version: 1.0.0
metadata:
  semse:
    tags: [proyecto, hitos, cronograma]
    intents: [project_report, schedule_plan]
    related_skills: [seguimiento-pagos]
---

Body content.
`,
  });

  const loader = loadFrom(dir);
  const skill = loader.getByName("gestion-proyectos");

  assert.ok(skill, "skill should have parsed");
  assert.deepEqual(skill!.tags, ["proyecto", "hitos", "cronograma"]);
  assert.deepEqual(skill!.intents, ["project_report", "schedule_plan"]);
  assert.deepEqual(skill!.relatedSkills, ["seguimiento-pagos"]);
});

test("skill-loader: reads metadata.semse.agents alongside existing nested fields", () => {
  const dir = makeSkillsDir({
    "backend-api-aaa": `---
name: backend-api-aaa
description: "Backend API AAA"
metadata:
  semse:
    tags: [backend, api]
    intents: [build_api]
    agents: [backend-agent, architect-agent]
---

Body content.
`,
  });

  const loader = loadFrom(dir);
  const skill = loader.getByName("backend-api-aaa");

  assert.ok(skill);
  assert.deepEqual(skill!.agents, ["backend-agent", "architect-agent"]);
  assert.deepEqual(skill!.tags, ["backend", "api"]);
});

test("skill-loader: a skill with no agents declared defaults to an empty array, not excluded", () => {
  const dir = makeSkillsDir({
    "legacy-skill": `---
name: legacy-skill
description: "A skill written before agent affinity existed"
metadata:
  semse:
    tags: [legacy]
    intents: [legacy_intent]
---

Body content.
`,
  });

  const loader = loadFrom(dir);
  const skill = loader.getByName("legacy-skill");

  assert.ok(skill);
  assert.deepEqual(skill!.agents, []);
});

test("skill-loader: version is optional — a skill without it still parses", () => {
  const dir = makeSkillsDir({
    "no-version": `---
name: no-version
description: "No version declared"
metadata:
  semse:
    tags: [x]
---

Body content.
`,
  });

  const loader = loadFrom(dir);
  const skill = loader.getByName("no-version");

  assert.ok(skill);
  assert.equal(skill!.name, "no-version");
});
