"use client";

/**
 * PUTs a file to a signed upload URL (Supabase Storage, or the local driver's equivalent),
 * reporting progress. The file goes straight to storage, not through the application server.
 */
export function putFile(
  url: string,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "application/pdf");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error("The file could not be uploaded. Please try again."));
    xhr.onerror = () => reject(new Error("The upload was interrupted. Check your connection."));
    xhr.send(file);
  });
}
