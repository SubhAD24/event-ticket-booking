import { cancellationDelivery, cancellationScope } from "../verification/cancellationDelivery.ts";
import express from "express";
import { rateLimit } from "express-rate-limit";
import type { Pool } from "pg";
import { z } from "zod";
import { requireUser } from "../identity/authorize.ts";
import { verifyPassword } from "../identity/password.ts";
import { proof } from "../identity/recovery.ts";
import { issueCode } from "../verification/codes.ts";
import type { Delivery } from "../verification/delivery.ts";
import { cancelMyBooking, listMyBookings } from "./customerBookings.ts";

const selection = z.strictObject({
  quantity:z.number().int().positive(), mobile:z.string().regex(/^\+[1-9]\d{7,14}$/).optional(),
  password:z.string().max(128).optional()
});
export function bookingsRoutes(pool: Pool, secret: Uint8Array, send: Delivery, verifiedCancellation: boolean) {
  const mode = cancellationDelivery({...process.env,DATABASE_URL:pool.options.connectionString});
  const demo = mode === "demo";
  const router = express.Router();
  router.use(requireUser(pool,secret),express.json({limit:"4kb"}));
  router.get("/me",async (_req,res)=>{
    res.set("Cache-Control","no-store").json({items:await listMyBookings(pool,res.locals.userId),
      verifiedCancellation, localDelivery:demo});
  });
  router.param("id",(req,res,next,id)=>{
    if(z.uuid().safeParse(id).success) next();
    else res.status(400).json({error:{message:"Invalid booking ID."}});
  });
  router.post("/:id/cancel-code",rateLimit({windowMs:600000,limit:20}),async(req,res)=>{
    if (!verifiedCancellation) { res.sendStatus(404); return; }
    const user=res.locals.userId, id=req.params.id;
    const parsed=selection.safeParse(req.body);
    if(!parsed.success){res.status(400).json({error:{message:"Enter a valid quantity and mobile number with country code."}});return;}
    const {quantity,mobile,password}=parsed.data;
    const {rows}=await pool.query(`SELECT u.mobile,u.password_hash,b.ticket_count-b.cancelled_count AS remaining,
      e.starts_at>clock_timestamp() AS upcoming FROM bookings b JOIN users u ON u.id=b.user_id
      JOIN events e ON e.id=b.event_id WHERE b.id=$1 AND b.user_id=$2`,[id,user]);
    const row=rows[0];
    if(!row){res.status(404).json({error:{message:"Booking not found."}});return;}
    if(!row.upcoming || quantity>row.remaining){res.status(409).json({error:{message:"These tickets cannot be cancelled."}});return;}
    if(!row.mobile && ((!demo && !mobile) || !password || !await verifyPassword(password,row.password_hash))){
      res.status(403).json({error:{message:"Enter your current password to link a mobile number."}});return;
    }
    const to=demo ? "demo" : row.mobile ?? mobile;
    const challenge=await issueCode(pool,secret,user,cancellationScope(mode,id),to,quantity);
    if(!challenge){res.status(429).json({error:{message:"Wait one minute before requesting another code."}});return;}
    try {if (!demo) await send({channel:"sms",to,...challenge,quantity});}
    catch {await pool.query("DELETE FROM verification_codes WHERE id=$1",[challenge.id]);
      res.status(503).json({error:{message:"SMS delivery is unavailable. Your tickets are still valid."}});return;}
    res.set("Cache-Control","no-store").status(202).json(demo ? {challengeId:challenge.id,demoCode:challenge.code} : {challengeId:challenge.id,mobileHint:to.slice(-4)});
  });
  router.post("/:id/cancel",async(req,res)=>{
    const noBody = req.body === undefined && !req.headers["transfer-encoding"] && Number(req.headers["content-length"] ?? 0) === 0;
    const full = noBody || z.strictObject({}).safeParse(req.body).success;
    const code = proof.safeParse(req.body);
    if (!full && (!verifiedCancellation || !code.success)) {
      res.status(400).json({error:{code:"INVALID_CODE",message:"Invalid cancellation request.",requestId:res.locals.requestId}});
      return;
    }
    const result = await cancelMyBooking(pool,res.locals.userId,req.params.id,secret,code.data,mode);
    if(typeof result!=="string"){res.json({booking:result});return;}
    const errors={
      BOOKING_NOT_FOUND:[404,"Booking not found."],ALREADY_CANCELLED:[409,"All tickets were already cancelled."],
      EVENT_STARTED:[409,"This event has started."],INVALID_CODE:[400,"Enter a valid, unused verification code."],
      INVALID_QUANTITY:[409,"Ticket quantity changed. Request another code."],PHONE_CHANGED:[409,"Your linked number changed. Request another code."]
    } as const;
    const [status,message]=errors[result];
    res.status(status).json({error:{code:result,message,requestId:res.locals.requestId}});
  });
  return router;
}
