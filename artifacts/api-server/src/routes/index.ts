import { Router, type IRouter } from "express";
import healthRouter from "./health";
import topicsRouter from "./topics";
import templatesRouter from "./templates";

const router: IRouter = Router();

router.use(healthRouter);
router.use(topicsRouter);
router.use(templatesRouter);

export default router;
