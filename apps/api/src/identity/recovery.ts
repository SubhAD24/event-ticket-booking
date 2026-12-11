import express from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { hashPassword } from "./password.ts";
import { withTransaction } from "../db/withTransaction.ts";
import { issueCode, consumeCode } from "../verification/codes.ts";
import type { Delivery } from "../verification/delivery.ts";

export const proof = z.strictObject({challengeId:z.uuid(),code:z.string().regex(/^\d{6}$/)});
const emailBody=z.strictObject({email:z.string().trim().toLowerCase().max(254).email()});
export function recoveryRoutes(pool:Pool,secret:Uint8Array,send:Delivery) {
  const router=express.Router();
  router.post("/forgot-password",async(req,res)=>{
    const parsed=emailBody.safeParse(req.body);
    if(!parsed.success){res.status(400).json({error:{message:"Enter a valid email address."}});return;}
    const user=(await pool.query("SELECT id,email FROM users WHERE email=$1",[parsed.data.email])).rows[0];
    if(user){
      const challenge=await issueCode(pool,secret,user.id,"reset",user.email,0);
      if(challenge){
        // Respond uniformly; failed delivery invalidates only this issue.
        void send({channel:"email",to:user.email,...challenge,quantity:0}).catch(async()=>{
          await pool.query("DELETE FROM verification_codes WHERE id=$1",[challenge.id]);
          console.error("Password recovery delivery failed");
        }).catch(()=>console.error("Password recovery cleanup failed"));
      }
    }
    res.set("Cache-Control","no-store").status(202).json({message:"If the account exists, check your email for a code."});
  });
  router.post("/reset-password",async(req,res)=>{
    const input=emailBody.extend({code:z.string().regex(/^\d{6}$/),password:z.string().min(12).max(128)}).safeParse(req.body);
    if(!input.success){res.status(400).json({error:{message:"Enter the six-digit code and a password of 12–128 characters."}});return;}
    const {email,code,password}=input.data;
    const success=await withTransaction(pool,async tx=>{
      const entry=await tx.query("SELECT c.user_id,c.id FROM verification_codes c JOIN users u ON u.id=c.user_id WHERE u.email=$1 AND c.scope='reset'",[email]);
      const user=entry.rows[0]?.user_id;
      if(!user || !await consumeCode(tx,secret,user,"reset",entry.rows[0].id,code))return false;
      await tx.query("UPDATE users SET password_hash=$2,session_version=session_version+1 WHERE id=$1",[user,await hashPassword(password)]);
      return true;
    });
    if(!success){res.status(400).json({error:{message:"Invalid or expired code. Request another code."}});return;}
    res.sendStatus(204);
  });
  return router;
}
