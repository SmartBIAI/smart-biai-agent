const topicPattern = /^[#＃]?[\p{L}\p{N}\p{M}_]{1,35}$/u;
export const splitTopics = value => String(value || '').split(/[、,，\s]+/u).filter(Boolean);
export const topicText = topics => topics.map(topic => '#' + topic).join(' ');

export function distinctTopics(topics) {
  const seen = new Set();
  return topics.flatMap(topic => {
    const value = topic.trim().normalize('NFKC').replace(/^#/u, '');
    const key = value.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [value];
  });
}

export const validTopic = topic => typeof topic === 'string' && topicPattern.test(topic.trim().normalize('NFKC'));

export function publicationTopics(values = []) {
  if (!Array.isArray(values) || values.length > 5 || values.some(topic => !validTopic(topic))) {
    throw Object.assign(new Error('请输入最多 5 个话题，每个话题最多 35 字，使用文字、数字或下划线。'), { status: 400 });
  }
  return distinctTopics(values);
}

export function platformCopy(platform, { title, description, topics = [] }) {
  const youtube = platform === 'YouTube';
  const copy = youtube ? description : title;
  const inline = [...[title, youtube && description].filter(Boolean).join(' ').normalize('NFKC')
    .matchAll(/#([\p{L}\p{N}\p{M}_]+)/gu)].map(match => match[1].toLowerCase());
  const tags = topicText(distinctTopics(topics).filter(topic => !inline.includes(topic.toLowerCase())));
  const joined = [copy, tags].filter(Boolean).join(youtube ? '\n\n' : ' ');
  const limit = youtube ? 1000 : 100;
  if (joined.length > limit) {
    throw Object.assign(new Error(`文案和话题合计超过 ${limit} 字，请缩短后再试。`), { status: 400 });
  }
  return youtube ? { title, description: joined } : { title: joined, description: '' };
}

export function campaignCopyBudget(platform, fixed) {
  const youtube = platform === 'YouTube';
  const tagsLength = topicText(fixed).length;
  return (youtube ? 1000 : 100) - (tagsLength ? tagsLength + (youtube ? 2 : 1) : 0);
}
