import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";

const router: IRouter = Router();
const CLOUDINARY_FOLDER = "quran-reel-backgrounds";

function getCloudinaryConfig() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Cloudinary is not configured.");
  }
  return { cloudName, apiKey, apiSecret };
}

router.post("/cloudinary/signature", (req, res): void => {
  const resourceType = req.body?.resourceType;
  if (resourceType !== "image" && resourceType !== "video") {
    res.status(400).json({ message: "نوع الخلفية غير صالح." });
    return;
  }

  try {
    const { cloudName, apiKey, apiSecret } = getCloudinaryConfig();
    const timestamp = Math.floor(Date.now() / 1000);
    const signatureBase = `folder=${CLOUDINARY_FOLDER}&timestamp=${timestamp}`;
    const signature = createHash("sha1")
      .update(`${signatureBase}${apiSecret}`)
      .digest("hex");

    res.json({
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder: CLOUDINARY_FOLDER,
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
    });
  } catch (error) {
    req.log.error({ err: error }, "Cloudinary is not configured");
    res.status(503).json({
      message: "رفع الخلفيات غير متاح حاليًا. تحقّق من إعدادات Cloudinary.",
    });
  }
});

export default router;