import { apiUrl } from "./api-base";

type CloudinarySignature = {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  uploadUrl: string;
};

type CloudinaryUploadResponse = {
  secure_url?: string;
  duration?: number;
  error?: { message?: string };
};

const CHUNK_SIZE = 20 * 1024 * 1024;
// Cloudinary caps a single upload request at 100 MiB. Keep the direct-upload
// threshold below that value so multipart overhead can never cross the limit.
const SINGLE_UPLOAD_LIMIT = 90 * 1024 * 1024;

export async function uploadBackgroundToCloudinary(
  file: File,
  onProgress?: (ratio: number) => void,
) {
  const resourceType = isVideoFile(file) ? "video" : "image";
  const signatureResponse = await fetch(apiUrl("/api/cloudinary/signature"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ resourceType }),
  });
  const signaturePayload = (await signatureResponse.json().catch(() => null)) as
    | { message?: string }
    | CloudinarySignature
    | null;
  if (!signatureResponse.ok || !signaturePayload || !("uploadUrl" in signaturePayload)) {
    const message = signaturePayload && "message" in signaturePayload ? signaturePayload.message : undefined;
    throw new Error(message ?? "تعذّر تجهيز رفع الخلفية.");
  }

  const signature = signaturePayload as CloudinarySignature;
  // Large images need chunked upload too. Restricting chunking to videos lets
  // a 100+ MiB file fall through to Cloudinary's single-request limit.
  if (file.size <= SINGLE_UPLOAD_LIMIT) {
    return uploadChunk(
      signature.uploadUrl,
      file,
      0,
      file.size,
      signature,
      undefined,
      onProgress,
    );
  }

  const uploadId = crypto.randomUUID();
  let uploaded = 0;
  let result: { secureUrl: string; duration?: number } | undefined;
  while (uploaded < file.size) {
    const next = Math.min(file.size, uploaded + CHUNK_SIZE);
    result = await uploadChunk(
      signature.uploadUrl,
      file.slice(uploaded, next),
      uploaded,
      file.size,
      signature,
      uploadId,
      (ratio) => onProgress?.((uploaded + ratio * (next - uploaded)) / file.size),
    );
    uploaded = next;
  }
  if (!result) throw new Error("فشل رفع الخلفية إلى Cloudinary.");
  onProgress?.(1);
  return result;
}

function uploadChunk(
  uploadUrl: string,
  file: Blob,
  start: number,
  total: number,
  signature: CloudinarySignature,
  uploadId: string | undefined,
  onProgress?: (ratio: number) => void,
) {
  const end = start + file.size - 1;
  const form = new FormData();
  form.append("file", file);
  form.append("api_key", signature.apiKey);
  form.append("timestamp", String(signature.timestamp));
  form.append("signature", signature.signature);
  form.append("folder", signature.folder);

  return new Promise<{ secureUrl: string; duration?: number }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", uploadUrl);
    if (uploadId) {
      request.setRequestHeader("Content-Range", `bytes ${start}-${end}/${total}`);
      request.setRequestHeader("X-Unique-Upload-Id", uploadId);
    }
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    request.onerror = () => reject(new Error("تعذّر الاتصال بخدمة رفع الخلفيات."));
    request.onload = () => {
      const payload = parseJson<CloudinaryUploadResponse>(request.responseText);
      const isFinalChunk = end >= total - 1;
      // Cloudinary may answer an intermediate chunk with either 200 or 202
      // and without secure_url. Only the final chunk must contain the asset.
      const isPartial =
        request.status === 202 ||
        (!isFinalChunk &&
          request.status >= 200 &&
          request.status < 300 &&
          !payload?.secure_url);
      if (isPartial) {
        resolve({ secureUrl: "" });
        return;
      }
      if (request.status < 200 || request.status >= 300 || !payload?.secure_url) {
        reject(new Error(payload?.error?.message ?? "فشل رفع الخلفية إلى Cloudinary."));
        return;
      }
      resolve({ secureUrl: payload.secure_url, duration: payload.duration });
    };
    request.send(form);
  });
}

function parseJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function isVideoFile(file: File) {
  return (
    file.type.toLowerCase().startsWith("video/") ||
    /\.(mp4|mov|webm|m4v)$/i.test(file.name)
  );
}