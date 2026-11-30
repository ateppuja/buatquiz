import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function PATCH(
  req: Request,
  { params }: { params: { id: string; questionId: string } }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Sesi tidak valid." } },
        { status: 401 }
      );
    }

    const { questionId } = params;
    const body = await req.json();
    const { type, questionText, points, explanation, options, questionImage, passageId } = body;

    const updateData: any = {};
    if (type) updateData.type = type;
    if (questionText) updateData.questionText = questionText;
    if (points !== undefined) updateData.points = parseFloat(points);
    if (explanation !== undefined) updateData.explanation = explanation || null;
    if (questionImage !== undefined) updateData.questionImage = questionImage || null;
    if (passageId !== undefined) updateData.passageId = passageId || null;

    const question = await prisma.question.update({
      where: { id: questionId },
      data: updateData,
    });

    if (Array.isArray(options)) {
      const existingOptions = await prisma.questionOption.findMany({
        where: { questionId },
        orderBy: { orderIndex: "asc" },
      });
      const existingById = new Map(existingOptions.map((o) => [o.id, o]));
      const keptIds = new Set<string>();

      for (let i = 0; i < options.length; i++) {
        const opt = options[i];
        const key = opt.key || opt.optionKey || String.fromCharCode(65 + i);
        const text = opt.text ?? opt.optionText ?? "";
        const image = opt.image !== undefined ? (opt.image || null) : (opt.optionImage || null);
        const isCorrect = Boolean(opt.isCorrect);

        if (opt.id && existingById.has(opt.id)) {
          keptIds.add(opt.id);
          await prisma.questionOption.update({
            where: { id: opt.id },
            data: {
              optionKey: key,
              optionText: text,
              optionImage: image,
              isCorrect,
              orderIndex: i,
            },
          });
        } else {
          const created = await prisma.questionOption.create({
            data: {
              questionId: question.id,
              optionKey: key,
              optionText: text,
              optionImage: image,
              isCorrect,
              orderIndex: i,
            },
          });
          keptIds.add(created.id);
        }
      }

      // Delete only options that were explicitly removed by the teacher
      const removedIds = existingOptions
        .filter((o) => !keptIds.has(o.id))
        .map((o) => o.id);
      if (removedIds.length > 0) {
        await prisma.questionOption.deleteMany({
          where: { id: { in: removedIds } },
        });
      }
    }

    const completeQuestion = await prisma.question.findUnique({
      where: { id: questionId },
      include: { options: { orderBy: { orderIndex: "asc" } } },
    });

    return NextResponse.json({ success: true, data: completeQuestion });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Gagal memperbarui soal." } },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: { id: string; questionId: string } }
) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Sesi tidak valid." } },
        { status: 401 }
      );
    }

    const { questionId } = params;

    await prisma.question.delete({
      where: { id: questionId },
    });

    return NextResponse.json({ success: true, message: "Soal berhasil dihapus." });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Gagal menghapus soal." } },
      { status: 500 }
    );
  }
}
