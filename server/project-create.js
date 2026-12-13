import { mkdir } from "node:fs/promises";
import path from "node:path";

// An unreadable project.json or a folder of assets still belongs to somebody.
// Claim a fresh folder inside the store's writer queue. Non-recursive mkdir
// also protects against a second Studio process choosing the same slug.
export async function createUniqueProject(root, doc, enqueue, writeDoc) {
  await mkdir(root, { recursive: true });
  const base = doc.slug;
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const created = await enqueue(slug, async () => {
      try {
        await mkdir(path.join(root, slug));
      } catch (error) {
        if (error.code === "EEXIST") return null;
        throw error;
      }
      doc.slug = slug;
      return writeDoc(slug, doc);
    });
    if (created) return created;
  }
}
