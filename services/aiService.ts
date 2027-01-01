import { NameCodes } from '../shared/names';
import { Client, AISummaryResponse } from "../types";
import { askAi } from './apiService';

/** With `hide`, the AI gets a code instead of this client's name. */
const ask = async (prompt: string, { json = false, hide }: { json?: boolean; hide?: string } = {}): Promise<string> => {
  const codes = new NameCodes();
  if (hide) codes.learn([hide]);
  const { data, error } = await askAi([{ role: 'user', content: codes.hide(prompt) }], { json });
  if (error || !data?.message.content) throw new Error(error || 'No response from AI');
  return hide ? codes.show(data.message.content) : data.message.content;
};

/**
 * Generates a concise summary of client notes and suggests talking points.
 */
export const generateClientSummary = async (client: Client, hideNames = false): Promise<AISummaryResponse> => {
  try {
    const prompt = `
      You are an assistant for a busy service professional.
      Here is the historical data for client: ${client.name}.
      
      Preferences: ${client.preferences}
      
      Past Notes:
      ${client.notes.join('\n')}
      
      Please provide a JSON object with:
      1. "summary": A very short summary of their history (max 2 sentences).
      2. "keyTopics": An array of 3 key topics or facts derived from the notes.
      3. "suggestedTalkingPoints": An array of 2 suggested professional talking points for today's visit.
    `;

    return JSON.parse(await ask(prompt, { json: true, hide: hideNames ? client.name : undefined })) as AISummaryResponse;

  } catch (error) {
    console.error("Error generating client summary:", error);
    return {
      summary: "Could not generate AI summary at this time.",
      keyTopics: [],
      suggestedTalkingPoints: ["Ask about their day", "Confirm service details"]
    };
  }
};

/**
 * Drafts a follow-up message after an appointment.
 */
export const generateFollowUpMessage = async (clientName: string, serviceName: string, notes: string, hideNames = false): Promise<string> => {
  try {
    const prompt = `
      Draft a friendly, short SMS text message (max 160 chars) to ${clientName} who just had a ${serviceName}.
      The service professional added these notes after the visit: "${notes}".
      Include a request for feedback or a review link placeholder if appropriate based on the tone.
      Do not include hashtags. Keep it personal and warm.
      Return ONLY the message text, no quotes or explanation.
    `;

    return await ask(prompt, { hide: hideNames ? clientName : undefined });

  } catch (error) {
    console.error("Error generating follow-up:", error);
    return `Hi ${clientName}, thanks for coming in for your ${serviceName}! We hope you love it.`;
  }
};
