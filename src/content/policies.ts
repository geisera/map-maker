// Customer-facing policies. TODO(legal): have a lawyer review before live checkout opens.
// Business facts come from the owner (2026-12-02): Metanomic Automated Systems LLC, a single-member LLC,
// doing business as Worldbuilder Maps; all sales final; drafts kept for 30 days.

export type PolicySection = { heading: string; paragraphs: string[]; list?: string[] };
export type Policy = { title: string; updated: string; intro: string; sections: PolicySection[] };

export const business = {
  legalName: "Metanomic Automated Systems LLC",
  tradeName: "Worldbuilder Maps",
  draftRetentionDays: 30,
};

// Where customers write to. SUPPORT_EMAIL (or EMAIL_REPLY_TO) is read when the site is built.
export function contactLine(env: Record<string, string | undefined> = process.env) {
  const email = env.SUPPORT_EMAIL?.trim() || env.EMAIL_REPLY_TO?.trim();
  return email ? `email ${email}` : "reply to any email we sent about your order";
}

const updated = "December 6, 2026";
const who = `${business.tradeName} is a trade name of ${business.legalName}, a single-member limited liability company ("we", "us").`;

export function policies(contact = contactLine()): Record<"terms" | "privacy" | "refunds" | "shipping", Policy> {
  return {
    terms: {
      title: "Terms of service", updated,
      intro: `${who} These terms apply when you use the map studio at this site or order a print. By using the site or placing an order you agree to them.`,
      sections: [
        { heading: "Using the studio", paragraphs: [
          "You can upload a sketch of a map, choose a style, and have it illustrated. Illustrations are made by an AI image service and can differ from your sketch: names, coastlines and details may change. Check every illustration, including the place names, before you download it or order a print.",
          "Only upload sketches you made or have the rights to use. Do not upload anything unlawful, hateful, sexual, or that infringes someone else's rights. Sketches and illustrations are checked automatically, and we may refuse or remove content that breaks these rules.",
          "Each browser can start a limited number of illustrations per day.",
        ] },
        { heading: "Your account", paragraphs: [
          "You do not need to sign up. Your email address is your account: sign in on the Your maps page with a one-time code we email you to keep your maps on any device and see the orders you paid for with that address. Keep access to your email secure, because anyone who can read it can sign in.",
        ] },
        { heading: "Emails from us", paragraphs: [
          "When you give us your email address (to save a map, to sign in, or when you pay for an order) you agree that we may email you about your maps and orders. Besides emails about an order you placed, that includes a reminder if you leave an order or a saved map unfinished, and a request to review your print after it ships. Every one of these emails has an unsubscribe link; emails about orders you place still arrive after you unsubscribe.",
        ] },
        { heading: "Reviews", paragraphs: [
          "If you leave a review of your print, you allow us to show it, with the name you give, on this site and in our marketing, without payment. Leave the name blank if you'd rather not be named.",
        ] },
        { heading: "Your sketches and illustrations", paragraphs: [
          "You keep whatever rights you have in your sketch. As between you and us, you may use the illustrations made from it for any lawful purpose. Because illustrations are made by AI, they may not be protected by copyright, and similar images may be made for other people.",
          "You let us store, process and send your sketch and illustrations to our service providers so that we can run the studio and print your orders. We do not use them for marketing without your permission.",
        ] },
        { heading: "Print orders", paragraphs: [
          "Prints are made to order by our print partner and shipped to addresses in the United States only. Before you order, you approve a proof that shows how the illustration will be cropped and where the edge and safe area fall. Prices are in US dollars. Sales tax, where it applies, is added at checkout. Payment is taken by Stripe when you place the order.",
          "Colours on paper or canvas can look different from your screen, and canvas prints lose a small margin at the edges as shown on the proof.",
          "If our print partner cannot make or ship your order, we will tell you and refund you in full.",
        ] },
        { heading: "Digital files", paragraphs: [
          "You can buy the full-resolution file of a finished map without a print. After payment it is available as JPEG and PNG, without the watermark, from your order page and your account. Prices are in US dollars; sales tax, where it applies, is added at checkout. Nothing is shipped, so you may buy one from anywhere.",
          "You may use a digital file you buy, and the file that comes with a print, for personal and commercial projects, including products you sell, such as books, games and prints. You may not resell or give away the file itself as a stand-alone digital image or stock asset.",
        ] },
        { heading: "All sales are final", paragraphs: [
          "Digital files are delivered as soon as payment is confirmed, so they cannot be refunded. If a file is missing or will not open, contact us and we will put it right.",
          "Because every print is made to order from your own map, we do not offer refunds, returns or cancellations once an order is paid. Damaged, faulty or lost prints are reprinted free of charge; see the refunds and reprints policy.",
        ] },
        { heading: "Availability and changes", paragraphs: [
          "We may change, suspend or end any part of the site at any time. We may update these terms; the version on this page when you place an order applies to that order.",
        ] },
        { heading: "Limits of our responsibility", paragraphs: [
          "The site and illustrations are provided as they are, without warranties beyond those the law requires. To the extent the law allows, we are not responsible for indirect or consequential losses, and our total responsibility for any order is limited to the amount you paid for it. Nothing in these terms limits rights you have under consumer law that cannot be limited.",
        ] },
        { heading: "Law and contact", paragraphs: [
          "These terms are governed by the laws of the Commonwealth of Pennsylvania and applicable US federal law.",
          `Questions about these terms: ${contact}.`,
        ] },
      ],
    },
    privacy: {
      title: "Privacy policy", updated,
      intro: `${who} This policy explains what we collect when you use the map studio or order a print, why, who we share it with, and how long we keep it.`,
      sections: [
        { heading: "What we collect", paragraphs: [], list: [
          "Your maps: the sketches you upload, the illustrations made from them, the style, framing, title and directions you choose, and whether you checked the place names.",
          "A draft cookie: a random identifier (mm_draft) that links this browser to its draft. We store only a scrambled form of it. You do not need an account.",
          "Your account, if you save a map with your email address or sign in: your email address and when you last signed in. There is no password; sign-in codes are stored only in scrambled form and expire after 10 minutes.",
          "Reviews you leave: thumbs up or down, the name you give and your comment.",
          "Orders: your name, email address, phone number if you give one, delivery address, what you ordered, what you paid and the sales tax. Stripe collects your card or other payment details; we never see or store them.",
          "Technical records: server logs of requests and errors, kept by our hosting provider for a short time.",
        ] },
        { heading: "How we use it", paragraphs: [], list: [
          "To run the studio, illustrate your sketches and save your draft.",
          "To make, ship and track your prints, and to email you about your order.",
          "To remind you about an order or a saved map you left unfinished, and to ask you to review your print, unless you unsubscribe.",
          "To show reviews you leave, with the name you give, on the site and in our marketing.",
          "To prevent abuse, keep the site secure, and keep the records the law requires for sales and taxes.",
        ] },
        { heading: "Who we share it with", paragraphs: [
          "We share only what each service needs, and we do not sell your information or use it for advertising.",
        ], list: [
          "OpenAI, which checks content and makes the illustrations from your sketch and directions.",
          "Supabase, which stores drafts, images and order records.",
          "Vercel, which hosts the site.",
          "Stripe, which takes payments and calculates sales tax.",
          "Prodigi, our print partner, which receives the print file, your name, delivery address, email address and phone number to make and ship your order.",
          "Resend, which sends our emails and keeps the shop inbox.",
        ] },
        { heading: "Cookies and storage", paragraphs: [
          "We use up to three cookies for customers: mm_draft, which keeps your draft for 30 days after your last visit; if you save a map with your email address, mm_saver, which keeps saving this browser's new maps to that address for a year; and, if you sign in, mm_account, which keeps you signed in for 90 days. Your light or dark theme choice is kept in your browser's local storage. We do not use advertising or analytics cookies.",
        ] },
        { heading: "How long we keep it", paragraphs: [
          `Drafts, with their sketches and illustrations, are deleted ${business.draftRetentionDays} days after they were last changed, unless you ordered a print from them or saved them to your account. Maps saved to your account are kept until 12 months after you last sign in. Orders, the maps they were made from, their print files and your delivery details are kept for as long as we need them for tax and accounting, normally seven years.`,
        ] },
        { heading: "Your choices", paragraphs: [
          "You do not need an account to use the studio or to order. When you pay, or when you save a map in the studio with your email address, that address becomes your account (we email you a link to sign in): sign in with it on the Your maps page to see your orders and saved maps. You can delete maps saved to your account on the Your maps page; a map you ordered a print of is then removed from your account but kept with the order. You can start a new map at any time with New map in the studio or Start a new map on the Your maps page. You can ask to see, correct or delete the information we hold about you, including your account; we will keep only what the law requires us to keep.",
          "Every reminder and review request has an unsubscribe link. After you unsubscribe we send you only emails about orders you place.",
          "The site is not intended for children under 13, and we do not knowingly collect their information.",
        ] },
        { heading: "Changes and contact", paragraphs: [
          "We will post any changes to this policy on this page with a new date.",
          `Questions or requests: ${contact}.`,
        ] },
      ],
    },
    refunds: {
      title: "Refunds and reprints", updated,
      intro: "Every print is made to order from your own map, so all sales are final. We do not offer refunds, returns, exchanges or cancellations once an order is paid.",
      sections: [
        { heading: "Free reprints", paragraphs: [
          "We will reprint your order free of charge if it arrives damaged, faulty or misprinted, or if it is lost in transit. Contact us within 30 days of delivery (or of the expected delivery date, for a lost parcel) with your order number and photos of any damage, including the packaging.",
        ] },
        { heading: "Not covered", paragraphs: [], list: [
          "Changing your mind, or ordering the wrong print, size or option.",
          "Anything shown on the proof you approved, including the crop, the edge and the place names.",
          "Differences in your sketch or in the AI illustration that you could see before ordering.",
          "Small colour differences between your screen and the printed material.",
          "Delivery problems caused by an incorrect address entered at checkout.",
        ] },
        { heading: "Digital files", paragraphs: [
          "A digital file is delivered as soon as payment is confirmed, so it cannot be refunded or exchanged. If the download is missing, incomplete or will not open, contact us and we will send it again.",
        ] },
        { heading: "Orders we cannot fulfil", paragraphs: [
          "If our print partner cannot make or ship your order, we will tell you and refund the full amount you paid, including sales tax, to your original payment method.",
        ] },
        { heading: "Contact", paragraphs: [`To request a reprint: ${contact}.`] },
      ],
    },
    shipping: {
      title: "Shipping", updated,
      intro: "Prints are made to order by our print partner and shipped to addresses in the United States.",
      sections: [
        { heading: "Where we ship", paragraphs: [
          "We ship to the 50 states and Washington, D.C. We do not yet ship to US territories, military (APO/FPO/DPO) addresses or other countries.",
        ] },
        { heading: "Delivery options", paragraphs: [
          "You choose Budget, Standard or Express delivery before you pay, and the price is shown before checkout. Each print is made before it ships, so allow a few business days for production on top of the carrier's delivery time. Delivery times vary by carrier and destination and are not guaranteed.",
        ] },
        { heading: "Tracking", paragraphs: [
          "We email you when your order ships, with the carrier and tracking number, and your order page shows the same details. Keep the link from your confirmation email to check on your order.",
        ] },
        { heading: "Problems with delivery", paragraphs: [
          `If your print arrives damaged or does not arrive, see the refunds and reprints policy, or ${contact}.`,
        ] },
      ],
    },
  };
}
