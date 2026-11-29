import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const { id: attemptId } = params;

    const attempt = await prisma.examAttempt.findUnique({
      where: { id: attemptId },
      select: { id: true, status: true, tabSwitchCount: true },
    });

    if (!attempt) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Sesi ujian tidak ditemukan." } },
        { status: 404 }
      );
    }

    if (attempt.status !== "IN_PROGRESS") {
      return NextResponse.json({
        success: true,
        data: { tabSwitchCount: attempt.tabSwitchCount },
      });
    }

    const updated = await prisma.examAttempt.update({
      where: { id: attemptId },
      data: {
        tabSwitchCount: { increment: 1 },
      },
      select: { tabSwitchCount: true },
    });

    return NextResponse.json({
      success: true,
      data: { tabSwitchCount: updated.tabSwitchCount },
    });
  } catch (error) {
    console.error("Record violation error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Gagal mencatat peringatan." } },
      { status: 500 }
    );
  }
}
