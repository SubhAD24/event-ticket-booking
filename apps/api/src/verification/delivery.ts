import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type Message = {channel:"sms"|"email";to:string;code:string;id:string;quantity:number};
export type Delivery = (message:Message)=>Promise<void>;
export const deliver: Delivery = async ({channel,to,code,id,quantity}) => {
  const text = channel==="sms" ? `Ticket Desk: ${code} authorises cancellation of ${quantity} ticket(s). Expires in 10 minutes.`
    : `Your Ticket Desk password reset code is ${code}. It expires in 10 minutes.`;
  if(process.env.OTP_MODE==="local" && process.env.NODE_ENV!=="production") {
    await mkdir(".ticket-outbox",{recursive:true,mode:0o700});
    await writeFile(join(".ticket-outbox",id+".txt"),code,{mode:0o600});
    return;
  }
  let response: Response;
  if(channel==="sms") {
    const {TWILIO_ACCOUNT_SID:sid,TWILIO_AUTH_TOKEN:token,TWILIO_FROM:from}=process.env;
    if(!sid || !token || !from) throw new Error("SMS delivery unavailable");
    response=await fetch("https://api.twilio.com/2010-04-01/Accounts/"+encodeURIComponent(sid)+"/Messages.json",{
      method:"POST",headers:{Authorization:"Basic "+Buffer.from(sid+":"+token).toString("base64")},
      body:new URLSearchParams({To:to,From:from,Body:text}),signal:AbortSignal.timeout(10000)});
  } else {
    const {RESEND_API_KEY:key,RESET_FROM_EMAIL:from}=process.env;
    if(!key || !from) throw new Error("Email delivery unavailable");
    response=await fetch("https://api.resend.com/emails",{method:"POST",
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
      body:JSON.stringify({from,to:[to],subject:"Reset your Ticket Desk password",text}),signal:AbortSignal.timeout(10000)});
  }
  if(!response.ok) throw new Error("Message delivery unavailable");
};
