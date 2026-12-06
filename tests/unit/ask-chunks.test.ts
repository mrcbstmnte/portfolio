import { describe, expect, it } from 'vitest';
import { buildChunks, buildVocabulary, contentHash } from '@/lib/ask/chunks';
import { experience } from '@/lib/content';
import { getAllProjects } from '@/lib/projects';

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe('ask chunks', () => {
  const chunks = buildChunks();
  const byId = (id: string) => chunks.find((c) => c.id === id);

  it('builds one chunk per role', () => {
    const roleChunks = chunks.filter((c) => c.id.startsWith('experience-'));
    const roleCount = experience.reduce((sum, c) => sum + c.roles.length, 0);
    expect(roleChunks).toHaveLength(roleCount);

    const paymongo = roleChunks.filter((c) => c.id.includes('paymongo'));
    expect(
      paymongo.some(
        (c) =>
          c.text.includes('Interim Technical Lead') &&
          c.text.includes('~₱10 million'),
      ),
    ).toBe(true);
    for (const chunk of roleChunks) expect(chunk.url).toBe('/#experience');
  });

  it('splits each case study by heading', () => {
    for (const project of getAllProjects()) {
      expect(byId(`project-${project.slug}-overview`)).toBeDefined();
      const headings = [...project.body.matchAll(/^## (.+)$/gm)].map((m) =>
        m[1].trim(),
      );
      expect(headings.length).toBeGreaterThan(0);
      for (const heading of headings) {
        const match = chunks.find(
          (c) =>
            c.projectSlug === project.slug &&
            c.id !== `project-${project.slug}-overview` &&
            c.title.includes(heading),
        );
        expect(match, `${project.slug}: ${heading}`).toBeDefined();
      }
      const own = chunks.filter((c) => c.projectSlug === project.slug);
      for (const chunk of own) {
        expect(chunk.url).toBe(`/projects/${project.slug}`);
      }
    }
  });

  it('keeps the case study eval write-up out of the index', () => {
    const feature = byId('project-portfolio-ask-about-marc');
    expect(feature?.text).toContain('It runs in the browser.');
    for (const chunk of chunks) {
      for (const phrase of [
        'How well it works',
        'Vue.js among',
        // RESIST really is a streetwear brand; only the invented claim is out.
        'founded a streetwear brand',
        'frontend framework among',
        'docs/ask-eval.md',
      ]) {
        expect(chunk.text, `${chunk.id}: ${phrase}`).not.toContain(phrase);
      }
    }
  });

  it('has profile, contact, skills and education chunks', () => {
    expect(byId('profile')?.url).toBe('/');
    expect(byId('contact')?.url).toBe('/#contact');
    expect(byId('education')?.url).toBe('/cv');
    const skillChunks = chunks.filter((c) => c.id.startsWith('skills-'));
    expect(skillChunks.length).toBeGreaterThan(0);
    for (const chunk of skillChunks) expect(chunk.url).toBe('/#skills');
  });

  it('ids are unique and kebab-case', () => {
    const ids = chunks.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(KEBAB);
  });

  it('vocabulary includes companies, skills and tech', () => {
    const vocabulary = buildVocabulary();
    expect(vocabulary).toContain('PayMongo Philippines Inc.');
    expect(vocabulary).toContain('PostgreSQL');
    expect(vocabulary).toContain('Kafka');
    expect(new Set(vocabulary).size).toBe(vocabulary.length);
  });

  it('contentHash changes when any chunk text changes and is stable otherwise', () => {
    const hash = contentHash(chunks, 'model-a');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash(buildChunks(), 'model-a')).toBe(hash);
    expect(contentHash(chunks, 'model-b')).not.toBe(hash);
    const edited = chunks.map((c, i) =>
      i === 0 ? { ...c, text: `${c.text}!` } : c,
    );
    expect(contentHash(edited, 'model-a')).not.toBe(hash);
  });
});
