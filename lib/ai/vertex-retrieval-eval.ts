import { getVertexClient, vertexConfigured } from "./vertex";
import { EMBEDDING_DIMENSIONS, MAX_EMBED_TEXT_LENGTH, SEMANTIC_MODEL, validVector, type Embed } from "../noah/semantic-retrieval";

/** Server-side adapter for the synthetic evaluation CLI only. Reuses Vertex
 * authentication; does not enable the existing Noah runtime or advertise a metric. */
export function vertexEvaluationEmbed(maxCalls:number):Embed {
  const project=process.env.NOAH_VERTEX_EVAL_PROJECT?.trim();
  if(process.env.NOAH_VERTEX_EVAL_APPROVED!=="true"||
     !project||project!==(process.env.GOOGLE_CLOUD_PROJECT||process.env.GCP_PROJECT_ID)?.trim()||
     process.env.VERCEL_ENV==="production"||!vertexConfigured()) {
    throw new Error("Vertex evaluation requires explicit approval for the configured non-production project.");
  }
  if(!Number.isSafeInteger(maxCalls)||maxCalls<1||maxCalls>30)throw new Error("Vertex request budget out of bounds.");
  let calls=0;
  return async (input,use,signal)=>{
    if(!input||input.length>MAX_EMBED_TEXT_LENGTH||signal.aborted)throw new Error("Invalid bounded embedding input.");
    if(++calls>maxCalls)throw new Error("Vertex evaluation request budget exhausted.");
    const reply=await getVertexClient().models.embedContent({
      model:SEMANTIC_MODEL,
      contents:input,
      config:{
        taskType:use,outputDimensionality:EMBEDDING_DIMENSIONS,autoTruncate:false,abortSignal:signal,
        httpOptions:{timeout:3500,retryOptions:{attempts:1}},
      },
    });
    const v=reply.embeddings?.[0]?.values;
    if(reply.embeddings?.length!==1||reply.embeddings[0].statistics?.truncated||!validVector(v))throw new Error("Invalid Vertex embedding response.");
    return v;
  };
}
