import {handler} from "@/server/http";
import {nextAccess} from "@/server/next-auth";
export const runtime="nodejs";
async function serve(req:Request){
  const {db,demo,clerk}=await nextAccess();
  return handler(req,db,demo,clerk);
}
export {serve as GET,serve as POST};
