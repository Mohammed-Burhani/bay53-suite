This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## ERP bill upload

Set `GEMINI_API_KEY` in the server environment. The reader uses `gemini-3.1-flash-lite` and tries `gemini-3.5-flash-lite` if the first model is temporarily unavailable. Set `GEMINI_BILL_MODEL` to pin a model. The reader uses the app's existing `NEXT_PUBLIC_GEMINI_API_KEY` when no server key is set. Use a separate server key for deployment. Variables prefixed with `NEXT_PUBLIC_` can be exposed to browsers.

1. Sign in to the correct company, open the relevant invoice list and choose **Bill Upload**. On **All Invoices**, select the type first. The upload opens over the list and uses the selected invoice type.
2. Choose **Scan with camera**, allow camera access and take one photo. Check the preview, then choose **Retake** or **Upload & read with Gemini**. Live preview requires HTTPS or localhost. Where unavailable, the device may offer its camera or photo picker. You can also select one PDF, JPEG, PNG or WebP up to 10 MB and click **Read with Gemini**. The app verifies your ERP session before sending the document to Gemini. Use documents approved for external processing. The reader accepts up to 200 lines.
3. Compare the extracted fields with the original, answer the prompts and click **Check matches**. Check the billing address and GSTIN, then the SKU, HSN, unit, tax and price. Correct missing details before creating a similar record.
4. Review the suggested ERP records, stock place, payment and totals. Add any extra charges required to match the printed total.
5. Select **Confirm & create** to save any missing ledgers or items and create the invoice directly in the ERP. The app checks for a duplicate printed bill number and assigns the next ERP invoice number for the selected type and stock place. If the save fails after creating a ledger or item, check matches again to reuse it.

Opening Stock and Absolute Stock are list-only pages. Upload is available for stock in, stock out and stock adjustments. Select the movement direction in the form when required.

## POS session provisioning

Set `ERP_API_BASE_URL` in the POS Supabase project's Edge Function secrets to the same ERP API base URL used by the app's `NEXT_PUBLIC_API_BASE_URL`. The `pos-provision` function checks `/Auth/CheckSession` against that ERP server before issuing POS access. If POS reports that it could not verify the session, check the ERP URL and the `pos-provision` function logs.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
