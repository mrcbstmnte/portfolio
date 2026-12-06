// Node-only: reads case studies from disk via lib/projects. Never import this
// from client code.
import { createHash } from 'node:crypto';
import { education, experience, profile, skills } from '@/lib/content';
import { getAllProjects } from '@/lib/projects';
import type { Chunk } from '@/lib/ask/types';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}

// `### ` subsections kept out of the index. The case study's eval write-up
// describes invented claims the model once made; as retrieved context those
// claims would read as facts and pass the grounding check.
const EXCLUDED_SUBSECTIONS = new Set(['How well it works']);

// Splits an MDX body into its `## ` sections, ignoring fenced code blocks and
// dropping excluded `### ` subsections (up to the next heading).
function splitSections(body: string): { heading: string; text: string }[] {
  const sections: { heading: string; lines: string[] }[] = [];
  let inFence = false;
  let skipping = false;
  for (const line of body.split('\n')) {
    if (line.trimStart().startsWith('```')) inFence = !inFence;
    const section = inFence ? null : /^## (.+)$/.exec(line);
    const subsection = inFence ? null : /^### (.+)$/.exec(line);
    if (section) {
      skipping = false;
      sections.push({ heading: section[1].trim(), lines: [] });
    } else if (subsection) {
      skipping = EXCLUDED_SUBSECTIONS.has(subsection[1].trim());
      if (!skipping && sections.length > 0) {
        sections[sections.length - 1].lines.push(line);
      }
    } else if (!skipping && sections.length > 0) {
      sections[sections.length - 1].lines.push(line);
    }
  }
  return sections.map(({ heading, lines }) => ({
    heading,
    text: lines.join('\n').trim(),
  }));
}

export function buildChunks(): Chunk[] {
  const chunks: Chunk[] = [];
  const used = new Set<string>();
  const add = (chunk: Omit<Chunk, 'id'> & { id: string }) => {
    chunks.push({ ...chunk, id: uniqueId(chunk.id, used) });
  };

  add({
    id: 'profile',
    title: 'Profile',
    text: [
      `Name: ${profile.name}`,
      `Title: ${profile.title}`,
      `Tagline: ${profile.tagline}`,
      `Summary: ${profile.summary}`,
      `Location: ${profile.location}`,
      `Years of experience: ${profile.yearsOfExperience}`,
    ].join('\n'),
    url: '/',
  });

  add({
    id: 'contact',
    title: 'Contact',
    text: [
      `Email: ${profile.email}`,
      `GitHub: ${profile.links.github}`,
      `LinkedIn: ${profile.links.linkedin}`,
    ].join('\n'),
    url: '/#contact',
  });

  for (const company of experience) {
    company.roles.forEach((role, index) => {
      add({
        id: `experience-${slugify(company.name)}-${index + 1}`,
        title: `${role.title} at ${company.name}`,
        text: [
          `Company: ${company.name}`,
          `Role: ${role.title}`,
          `Dates: ${role.start} to ${role.end ? role.end : 'present'}`,
          `Location: ${company.location}`,
          `Tech: ${company.tech.join(', ')}`,
          'Highlights:',
          ...role.highlights.map((h) => `- ${h}`),
        ].join('\n'),
        url: '/#experience',
      });
    });
  }

  for (const group of skills) {
    add({
      id: `skills-${slugify(group.label)}`,
      title: `Skills: ${group.label}`,
      text: `${group.label}: ${group.items.join(', ')}`,
      url: '/#skills',
    });
  }

  add({
    id: 'education',
    title: 'Education',
    text: education
      .map((e) => `${e.degree}, ${e.school} (${e.start}-${e.end})`)
      .join('\n'),
    url: '/cv',
  });

  for (const project of getAllProjects()) {
    const url = `/projects/${project.slug}`;
    add({
      id: `project-${project.slug}-overview`,
      title: `${project.title} (overview)`,
      text: [
        `Project: ${project.title}`,
        `Summary: ${project.summary}`,
        `Role: ${project.role}`,
        `Year: ${project.year}`,
        `Tech: ${project.tech.join(', ')}`,
        `Type: ${project.type}`,
      ].join('\n'),
      url,
      projectSlug: project.slug,
    });
    for (const { heading, text } of splitSections(project.body)) {
      add({
        id: `project-${project.slug}-${slugify(heading)}`,
        title: `${project.title} — ${heading}`,
        text: `${project.title} — ${heading}\n${text}`,
        url,
        projectSlug: project.slug,
      });
    }
  }

  return chunks;
}

export function buildVocabulary(): string[] {
  const terms = new Set<string>();
  for (const company of experience) {
    terms.add(company.name);
    company.tech.forEach((t) => terms.add(t));
  }
  for (const group of skills) group.items.forEach((s) => terms.add(s));
  for (const project of getAllProjects()) {
    terms.add(project.title.split(' — ')[0]);
    project.tech.forEach((t) => terms.add(t));
  }
  return [...terms];
}

// Company names and short project titles: the names a role claim can be
// about, used by the grounding check across answer sentences.
export function buildNames(): string[] {
  const names = new Set<string>();
  for (const company of experience) names.add(company.name);
  for (const project of getAllProjects()) {
    names.add(project.title.split(' — ')[0]);
  }
  return [...names];
}

export function contentHash(chunks: Chunk[], embedModel: string): string {
  return createHash('sha256')
    .update(JSON.stringify({ embedModel, chunks }))
    .digest('hex');
}
