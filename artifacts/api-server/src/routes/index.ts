import { Router, type IRouter } from "express";
import healthRouter from "./health";
import sceneExportRouter from "./scene-export";
import cloudinaryRouter from "./cloudinary";

const router: IRouter = Router();

router.use(healthRouter);
router.use(sceneExportRouter);
router.use(cloudinaryRouter);

export default router;
