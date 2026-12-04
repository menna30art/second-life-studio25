import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

// يسمح للفانكشن تاخد وقت أطول (تحليل + ٣ صور)
export const maxDuration = 60;

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function POST(req: Request) {
  try {
    // (١) تحقق من نوع الطلب قبل قراءة الفورم — بدل ما يرمي 500 برسالة parser خام
    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "Send multipart/form-data with an image file field" },
        { status: 400 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("image");

    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No image uploaded" }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const base64Image = Buffer.from(bytes).toString("base64");

    // (٢) تحليل الصورة واقتراح ٣ مشاريع
    const analysisResponse = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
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
                  imagePrompt: { type: Type.STRING },
                  materials: { type: Type.ARRAY, items: { type: Type.STRING } },
                  steps: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: [
                  "title",
                  "difficulty",
                  "timeEstimate",
                  "description",
                  "imagePrompt",
                  "materials",
                  "steps",
                ],
              },
            },
          },
          required: ["objectName", "projects"],
        },
      },
    });

    const data = JSON.parse(analysisResponse.text!);

    // (٣) توليد الصور التخيلية
    const projectsWithImages = await Promise.all(
      data.projects.map(async (project: any, index: number) => {
        try {
          const imgRes = await ai.models.generateContent({
            model: "gemini-3.1-flash-lite-image",
            contents: `Studio product photography of this finished DIY upcycled project in a bright modern home: ${project.imagePrompt}`,
            config: {
              responseModalities: ["IMAGE"],
            },
          });

          const parts = imgRes.candidates?.at(0)?.content?.parts || [];
          const imagePart = parts.find((p: any) => p.inlineData);
          const base64Data = imagePart?.inlineData?.data;
          const mimeType = imagePart?.inlineData?.mimeType || "image/png";

          if (base64Data) {
            return {
              ...project,
              previewImage: `data:${mimeType};base64,${base64Data}`,
            };
          }

          // الموديل رد من غير جزء صورة — نسجّل ده بدل ما يعدي في صمت
          console.error(`No image part returned for project ${index}`);
        } catch (err) {
          // (٤) كان catch فاضي — دلوقتي بيطبع سبب الفشل
          console.error(`Image generation failed for project ${index}:`, err);
        }

        // (٥) بديل pollinations: الفورمات الصح
        // شغال من غير مفتاح، بس بحد صورة واحدة كل ٤٥ ثانية لكل IP
        const encoded = encodeURIComponent(project.imagePrompt);
        return {
          ...project,
          previewImage: `https://image.pollinations.ai/prompt/${encoded}?width=800&height=600&nologo=true&seed=${Math.floor(Math.random() * 1000000) + index}`,
        };
      })
    );

    return NextResponse.json({
      objectName: data.objectName,
      projects: projectsWithImages,
    });
  } catch (error: any) {
    console.error("Gemini Error:", error?.message || error);
    // (٦) الرسالة للمستخدم عامة، والتفاصيل في اللوج على السيرفر
    return NextResponse.json(
      { error: "Failed to process image. Please try again." },
      { status: 500 }
    );
  }
}
