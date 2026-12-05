"use client";

import Image from "next/image";
import { useState } from "react";
import { Package } from "lucide-react";
import { cn } from "@/lib/utils";

export function ProductThumbnail({
  url,
  className,
}: {
  url?: string | null;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();

  return (
    <div
      aria-hidden="true"
      className={cn("relative grid shrink-0 place-items-center overflow-hidden rounded-md bg-muted", className)}
    >
      {url && url !== failedUrl ? (
        <Image
          alt=""
          src={url}
          fill
          unoptimized
          className="object-contain"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <Package className="size-5 text-muted-foreground" />
      )}
    </div>
  );
}
