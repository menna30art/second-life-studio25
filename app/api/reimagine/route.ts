import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function generateCloudflareImage(prompt: string): Promise<string | null> {
  try {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;
    if (!accountId || !apiToken) return null;

    const res = await fetch(
      `https://cloudflare.com{accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt: `Studio product photography of a finished DIY upcycled project in a bright modern home: ${prompt}, photorealistic, high quality`,
          steps: 4,
        }),
      }
    );

    if (!res.ok) return null;
    const data = await res.json();
    const base64Image = data?.result?.image;

    if (base64Image) {
      return `data:image/jpeg;base64,${base64Image}`;
    }
    return null;
  } catch {
    return null;
  }
}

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
            "Analyze this old, broken, or forgotten object. Invent 3 creative, practical DIY upcycling projects made specifically for this exact piece.",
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
                      imagePrompt: {
                        type: Type.STRING,
                        description: "Detailed visual description of the finished upcycled product (e.g., minimalist glass jar terrarium with small succulents on a wooden desk)",
                      },
                      materials: { type: Type.ARRAY, items: { type: Type.STRING } },
                      steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                    required: ["title", "difficulty", "timeEstimate", "description", "imagePrompt", "materials", "steps"],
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

    // توليد 3 صور حقيقية مخصصة عبر Cloudflare Flux AI
    const projectsWithImages = await Promise.all(
      data.projects.map(async (project: any) => {
        const aiImage = await generateCloudflareImage(project.imagePrompt);

        return {
          ...project,
          previewImage: aiImage,
          imageUrl: aiImage,
          image: aiImage,
          generatedImage: aiImage,
        };
      })
    );

    return NextResponse.json({
      objectName: data.objectName,
      projects: projectsWithImages,
    });
  } catch (error: any) {
    console.error("API Error:", error?.message || error);
    return NextResponse.json({ error: "Failed to process image" }, { status: 500 });
  }
}
