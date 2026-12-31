import { interpret } from './mock.mjs';

// Offline mode exercises the same tools and confirmation flow without calling an AI service.
// Semantic planning in live mode is provided by DeepSeek/Doubao, not this simulation adapter.
export function mockAgentPlanner(message, command) {
  return async ({ context, observations }) => {
    if (observations.length) {
      const last = observations.at(-1);
      if (last.ok && last.tool === 'prepare_automation') {
        const text = last.result?.kind === 'draft' && !last.result.ready
          ? '请继续补充草稿中列出的信息。'
          : '请检查任务卡片并确认设置。';
        return { calls: [{ tool: 'respond', arguments: { text } }] };
      }
      if(last.ok&&['prepare_project','prepare_project_intake','prepare_campaign','prepare_campaign_action'].includes(last.tool)) {
        const card=last.result;
        const text=card?.ready?'请检查卡片，然后确认保存或执行。':'已准备资料草稿。模拟模式可以在项目管理或推广计划页面补齐参数；真实模式支持继续对话收集。';
        return {calls:[{tool:'respond',arguments:{text}}]};
      }
      return {calls:[{tool:'respond',arguments:{text:last.ok ? last.result?.requiresConfirmation ? '草稿已准备，请检查参数、附件和报价后确认。' : '已查询演示数据。' : last.error}}]};
    }
    if (command) return {calls:[command]};
    const intent = interpret(message);
    const videos = context?.currentFiles?.filter(file => file.type === 'video' && /\.(mp4|mov)$/i.test(file.name)) ?? [];
    if (intent.publish && !intent.generate && videos.length === 1) return { calls: [{ tool: 'prepare_publication',
      arguments: { source: { kind: 'attachment', id: videos[0].id },
        changes: { ...(intent.targetId ? { accountId: intent.targetId } : {}), ...(intent.title ? { title: intent.title } : {}) } } }] };
    if (intent.generate || intent.generateImage) return {calls:[{tool:'prepare_generation',arguments:{kind:intent.generateImage?'image':'video',changes:{prompt:message,...(intent.model?{model:intent.model}:{}),...(intent.generateImage?{n:intent.n}: {ratio:intent.ratio,duration:intent.duration})}}}]};
    if (intent.query) return {calls:[{tool:'list_accounts',arguments:{...(intent.targetId?{id:intent.targetId}:{}),...(intent.platform?{platform:intent.platform}:{}),...(intent.country?{country:intent.country}:{})}}]};
    if (intent.imageQuery || intent.taskQuery) return {calls:[{tool:'list_tasks',arguments:{kind:intent.imageQuery?'image':'publication',scope:'workspace'}}]};
    return {calls:[{tool:'respond',arguments:{text:'离线模拟可体验查询、草稿和确认流程；也可以点击生成结果上的“调整参数”复用已有创作。自由表达的多轮理解请配置对话 AI 并使用真实模式。'}}]};
  };
}
