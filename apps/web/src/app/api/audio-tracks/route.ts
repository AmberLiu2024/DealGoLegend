import { readdir } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function audioUrl(fileName: string): string {
  return `/audio/${encodeURIComponent(fileName)}`;
}

function titleFromFile(fileName: string): string {
  return fileName.replace(/\.mp3$/i, "");
}

export async function GET() {
  const audioDirectory = path.join(process.cwd(), "public", "audio");

  try {
    const entries = await readdir(audioDirectory, { withFileTypes: true });
    const tracks = entries
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".mp3"))
      .map((entry) => ({
        title: titleFromFile(entry.name),
        url: audioUrl(entry.name)
      }))
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));

    return NextResponse.json({ tracks });
  } catch {
    return NextResponse.json({ tracks: [] });
  }
}
