import { revalidatePath, revalidateTag } from "next/cache";

export function revalidateGeneration() {
  revalidateTag("generation", "max");
  revalidatePath("/");
  revalidatePath("/stima-luce");
  revalidatePath("/api/generation");
  revalidatePath("/api/mail/mix-chart");
}
