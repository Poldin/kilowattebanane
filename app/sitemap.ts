import type { MetadataRoute } from "next";
import { publicSiteUrl } from "@/lib/app-url";
import { ANSWER_QUESTIONS, answerPath } from "@/lib/answers/questions";
import { latestAnswers } from "@/lib/answers/store";
import { campaignPath, listCampaigns } from "@/lib/crowd/campaigns";
import { romeToday } from "@/lib/day-ahead-query";
import { listLearnChapters } from "@/lib/learn/db";
import { learnChapterPath } from "@/lib/learn/types";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = publicSiteUrl();
  const today = romeToday();
  const chapters = await listLearnChapters(false).catch(() => []);
  const answers = await latestAnswers().catch(() => []);
  const answerDate = new Map(answers.map((row) => [row.question_slug, row.answer_date]));

  return [
    {
      url: base,
      lastModified: today,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: `${base}/offer-compare`,
      lastModified: today,
      changeFrequency: "daily",
      priority: 0.85,
    },
    {
      url: `${base}/domande`,
      lastModified: answers[0]?.answer_date ?? today,
      changeFrequency: "daily",
      priority: 0.8,
    },
    ...ANSWER_QUESTIONS.map((q) => ({
      url: `${base}${answerPath(q.slug)}`,
      lastModified: answerDate.get(q.slug) ?? today,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    {
      url: `${base}/comunita-energetiche`,
      lastModified: today,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${base}/campagne`,
      lastModified: today,
      changeFrequency: "weekly",
      priority: 0.75,
    },
    ...listCampaigns().map((campaign) => ({
      url: `${base}${campaignPath(campaign.slug)}`,
      lastModified: today,
      changeFrequency: "weekly" as const,
      priority: 0.65,
    })),
    {
      url: `${base}/cer-stats`,
      lastModified: today,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: `${base}/home-assistant`,
      lastModified: today,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${base}/mcp`,
      lastModified: today,
      changeFrequency: "monthly",
      priority: 0.4,
    },
    {
      url: `${base}/privacy`,
      lastModified: today,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${base}/termini`,
      lastModified: today,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${base}/anno-luce`,
      lastModified: today,
      changeFrequency: "monthly",
      priority: 0.45,
    },
    {
      url: `${base}/learn`,
      lastModified: today,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    ...chapters.map((chapter) => ({
      url: `${base}${learnChapterPath(chapter.slug)}`,
      lastModified: today,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
  ];
}
