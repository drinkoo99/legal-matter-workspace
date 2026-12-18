import { createCn } from "cn/config";

/**
 * Class-name merging aware of Docket's custom font-size tokens (globals.css). Without this, a
 * size such as `text-body-sm` is treated as a colour and dropped when a colour class like
 * `text-status-warning` follows it.
 */
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: ["display", "headline", "title", "body", "body-sm", "label"] }],
    },
  },
});
