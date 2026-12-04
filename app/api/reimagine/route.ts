import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function POST(req: Request) {
  try {
    const formData = await req.formData();
    const file = formData.get("image") as File;

    if (!file) {
      return NextResponse.json({ error: "No image uploaded" }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const base64Image = Buffer.from(bytes).toString("base64");

    const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
    let analysisResponse = null;

    for (const modelName of models) {
      try {
        analysisResponse = await ai.models.generateContent({
          model: modelName,
          contents: [
            {
              inlineData: {
                data: base64Image,
                mimeType: file.type,
              },
            },
            "Analyze this old, broken, or forgotten object. Invent 3 creative, practical DIY upcycling projects made specifically for this exact piece. For each project, also generate a clean, modern flat-vector SVG illustration (viewBox='0 0 600 400') depicting the finished upcycled product in pleasant sage green, warm wood/charcoal, and cream colors.",
          ],
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                objectName: { type: Type.STRING },
                projects: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      difficulty: { type: Type.STRING },
                      timeEstimate: { type: Type.STRING },
                      description: { type: Type.STRING },
                      svgCode: {
                        type: Type.STRING,
                        description: "Complete, valid <svg xmlns='http://w3.org' viewBox='0 0 600 400'>...</svg> vector illustration of the finished upcycled item.",
                      },
                      materials: { type: Type.ARRAY, items: { type: Type.STRING } },
                      steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ["title", "difficulty", "timeEstimate", "description", "svgCode", "materials", "steps"],
                  },
                },
              },
              required: ["objectName", "projects"],
            },
          },
        });
        if (analysisResponse) break;
      } catch {
        continue;
      }
    }

    if (!analysisResponse) {
      return NextResponse.json({ error: "AI is temporarily busy, please try again." }, { status: 503 });
    }

    const data = JSON.parse(analysisResponse.text!);

    const projectsWithImages = data.projects.map((project: any) => {
      let cleanSvg = (project.svgCode || "").trim();
      if (!cleanSvg.startsWith("<svg")) {
        cleanSvg = `<svg xmlns="http://w3.org" viewBox="0 0 600 400"><rect width="600" height="400" fill="#f4f7f5"/><text x="300" y="200" font-family="sans-serif" font-size="22" fill="#2e7d5b" text-anchor="middle">${project.title}</text></svg>`;
      }
      const base64Svg = Buffer.from(cleanSvg).toString("base64");

      return {
        ...project,
        previewImage: `data:image/svg+xml;base64,${base64Svg}`,
      };
    });

    return NextResponse.json({
      objectName: data.objectName,
      projects: projectsWithImages,
    });
  } catch (error: any) {
    console.error("API Error:", error?.message || error);
    return NextResponse.json({ error: "Failed to process image" }, { status: 500 });
  }
}
