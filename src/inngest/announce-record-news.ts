import { announceRecordNews, RECORD_NEWS_EVENT, type RecordNews } from "@/features/portal/server/record-news";

import { inngest } from "./client";

// Ticket #91: a document issued or lab results confirmed reach the patient by
// e-mail and push. Debounced per Pacient, cabinet and kind: a burst of
// confirmations makes one announcement, five minutes after the last of them
// (and at most fifteen after the first). The event carries ids only.
export const announceRecordNewsFn = inngest.createFunction(
  {
    id: "announce-record-news",
    triggers: [{ event: RECORD_NEWS_EVENT }],
    debounce: { key: "event.data.practiceId + '-' + event.data.patientId + '-' + event.data.kind", period: "5m", timeout: "15m" },
    retries: 2,
  },
  async ({ event, step }) => {
    const news = event.data as RecordNews;
    return step.run("announce", () => announceRecordNews(news));
  },
);
