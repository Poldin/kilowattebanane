import { revalidatePath, revalidateTag } from "next/cache";

export function revalidateGeneration() {
  revalidateTag("generation", "max");
  revalidatePath("/");
  revalidatePath("/anno-luce");
  revalidatePath("/api/generation");
  revalidatePath("/api/mail/mix-chart");
}
