import { useState, useEffect } from "react";
import { call, type FileItem } from "./store";
import { FileIcon } from "./ui";
export function Thumb({ file, size }: { file: FileItem; size: number }) {
  const [url, set] = useState("");
  useEffect(() => {
    let active = true,
      src = "";
    set("");
    if (file.hasThumbnail && !file.mimeType.startsWith("text/"))
      call<ArrayBuffer>("preview_file", {
        file: file.id,
        thumb: true,
        version: file.modifiedTime,
      })
        .then((data) => {
          if (active) {
            src = URL.createObjectURL(new Blob([data], { type: "image/jpeg" }));
            set(src);
          }
        })
        .catch(() => {});
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [file.id, file.modifiedTime, file.hasThumbnail, file.mimeType]);
  return url ? (
    <img
      alt=""
      draggable={false}
      className="thumb"
      src={url}
      width={size}
      height={size}
      onError={() => set("")}
    />
  ) : (
    <FileIcon f={file} size={size} />
  );
}
