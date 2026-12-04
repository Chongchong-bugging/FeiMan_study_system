// 为指定账号补充一批互相引用的知识点，让知识图谱 / 知识地球的“航线”能真正显示出来。
// 航线规则见 services/knowledgeGraph.js：A 的正文包含 B 的完整标题，就生成一条 A→B。
// 只新增，不修改也不删除任何已有笔记。重复执行会按标题跳过，可安全重跑。
//
//   node scripts/seed-demo-graph.js                 # 只创建知识点
//   node scripts/seed-demo-graph.js --email a@b.c   # 换账号
//   node scripts/seed-demo-graph.js --index         # 顺便写向量索引（会调用 Embedding 接口，消耗额度）
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');

const argv = process.argv.slice(2);
const flag = name => argv.includes(`--${name}`);
const argOf = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const EMAIL = argOf('email', 'xiaowu@qq.com');
const DO_INDEX = flag('index');

/* 每篇笔记的正文都刻意写入若干其他笔记的完整标题，从而生成预定航线。
   注意避免误伤：例如除“力学基础/能量守恒定律”外，任何正文都不出现“物理”二字，
   JVM 相关笔记也只写“堆/栈内存”而不写“物理内存”，否则会连出意料之外的航线。 */
const NOTES = [
  {
    title: '面向对象三大特性', status: 'mastered', reviewList: false,
    content: '面向对象编程有三大特性：封装、继承、多态。java封装 强调把字段设为 private，只通过 getter 和 setter 暴露受控的访问入口，避免外部随意修改内部状态。java继承 用 extends 让子类复用父类的字段与方法，形成 is-a 关系。多态 则让同一个方法调用在运行时根据实际对象类型表现出不同行为，是复用与扩展的关键。三者配合，才能让代码既稳定又容易演进。',
  },
  {
    title: '多态', status: 'in_progress', reviewList: true,
    content: '多态 的前提是 java继承 或接口实现：父类引用指向子类对象，调用同一个方法却得到不同结果。它依赖 方法重写 在子类中给出自己的实现，运行期再按实际类型分派。若父类方法是 private、static 或 final，则无法被覆盖，也就没有多态效果。在 Java 里，接口与抽象类 是承载多态最常见的两种载体：抽象类表达 is-a 的强继承关系，接口表达 can-do 的能力约定。',
  },
  {
    title: '方法重写', status: 'mastered', reviewList: false,
    content: '方法重写 指子类给出与父类同签名、同返回类型（或其子类型）的新实现，且重写后的访问权限不得收窄。它和重载不同：重载发生在同一个类中，靠参数列表区分；重写发生在继承链上，靠运行期分派。重写是 多态 得以成立的机制基础，也是 java继承 里最容易踩坑的地方——忘记加 @Override 注解时，签名写错会静默变成新增方法而不是覆盖。',
  },
  {
    title: '接口与抽象类', status: 'not_started', reviewList: false,
    content: '接口与抽象类 都不能直接实例化，但定位不同：抽象类可以有字段、构造器和已实现的方法，表达 is-a；接口只描述能力契约，一个类可以实现多个接口，表达 can-do。Java 8 之后接口允许 default 方法，两者界限变模糊，但选择依据仍然是是否需要共享状态。二者都依赖 方法重写 由子类补全实现，也都是实现 多态 的常见手段。理解它们，就理解了 面向对象三大特性 中继承与多态的落地方式。',
  },
  {
    title: 'JVM内存结构', status: 'in_progress', reviewList: false,
    content: 'JVM内存结构 通常划分为堆、方法区、虚拟机栈、本地方法栈和程序计数器。对象实例分配在堆上，栈帧里保存局部变量表与操作数栈，方法调用与返回都由虚拟机栈驱动。堆是内存占用最大、也最容易出问题的区域，因此需要 垃圾回收机制 来自动回收不再被引用的对象，避免手动释放导致的悬垂指针与内存泄漏。理解各区域的职责，才能读懂 OOM 与栈溢出分别发生在哪里。',
  },
  {
    title: '垃圾回收机制', status: 'not_started', reviewList: true,
    content: '垃圾回收机制 负责自动识别并回收不再可达的对象。判定存活用 GC Roots 可达性分析，而不是引用计数，因此能正确处理循环引用。回收算法上，年轻代用复制算法，老年代用标记-整理，配合分代假说把朝生夕死的对象挡在 Minor GC。停顿时间是关键指标：CMS 追求低停顿，G1 用分区来平衡吞吐与延迟。这些行为都发生在 JVM内存结构 的堆区里，所以调优前要先看清各代大小与晋升规则。',
  },
  {
    title: 'React组件通信', status: 'in_progress', reviewList: false,
    content: 'React组件通信 有几种典型方式：父传子用 props，子传父用回调函数，跨层级用 Context，兄弟或远亲组件则交给状态管理库。选择依据是数据的归属方是谁——谁拥有状态，谁就负责下发。对比 Vue响应式原理 的自动依赖收集，React 更强调显式与不可变：状态更新必须产生新引用，否则组件不会重新渲染。当通信链路变长、跨模块共享变多时，就需要 前端工程化 的目录约定与状态分层来兜底。',
  },
  {
    title: 'Vue响应式原理', status: 'not_started', reviewList: false,
    content: 'Vue响应式原理 在 Vue 3 中基于 Proxy 实现：读取时收集依赖，写入时触发更新，组件的渲染函数因此被登记为该数据的订阅者。相比 Vue 2 的 Object.defineProperty，Proxy 能侦测属性新增、删除与数组下标变化，不再需要 $set。与 React组件通信 的显式 props 流相比，Vue 的更新粒度更细，但心智模型要求你理解依赖收集发生在渲染期间。大型项目里它同样依赖 前端工程化 的模块化与构建约定。',
  },
  {
    title: '前端工程化', status: 'mastered', reviewList: false,
    content: '前端工程化 指用工程手段管理前端项目：模块化与组件拆分、构建与打包、代码规范与提交约束、自动化测试、持续集成与部署。它的目标不是绑定某个框架，而是让协作规模变大之后质量仍然可控。落到日常开发里，它决定了 React组件通信 的状态该放在哪一层、Vue响应式原理 的副作用该在哪个生命周期收敛，也决定了产物如何分包、如何缓存、如何灰度上线。',
  },
  {
    title: '力学基础', status: 'in_progress', reviewList: true,
    content: '力学基础 是经典物理的起点：牛顿三定律把力、质量与加速度的关系定量化。第一定律给出惯性参考系，第二定律 F=ma 是动力学的核心方程，第三定律说明作用力与反作用力总是成对出现。在此基础上，功、能、动量三个守恒量把复杂问题简化为初末状态的比较，其中 能量守恒定律 是最常用的一条。解题时先做受力分析、再选合适的守恒量，通常比逐段列运动方程更省。',
  },
  {
    title: '能量守恒定律', status: 'mastered', reviewList: false,
    content: '能量守恒定律 指出：孤立系统的总能量保持不变，能量只能在不同形式之间转化，不会凭空产生或消失。它是物理学中适用范围最广的定律之一，从碰撞与摆动的 力学基础 问题，到热学、电磁学乃至核反应都成立。用它解题的关键是选对系统边界、认清有哪些能量形式参与转化，以及是否有非保守力做功把机械能变成内能。相比逐过程列方程，守恒量的思路往往一步到位。',
  },
];

(async () => {
  // --dry-run：完全不连数据库，只在内存里跑一遍航线推导，用来验证有没有误连
  if (flag('dry-run')) {
    const { buildKnowledgeGraph } = require('../services/knowledgeGraph');
    const fake = NOTES.map((note, i) => ({ _id: `dry${i}`, title: note.title, content: note.content, contentFormat: 'markdown', status: note.status, reviewList: note.reviewList }));
    const graph = buildKnowledgeGraph(fake);
    const byTitle = new Map(fake.map(f => [f._id, f.title]));
    console.log(`═══ 试运行：${graph.nodes.length} 个节点 / ${graph.links.length} 条航线（不含已有笔记）═══`);
    for (const link of graph.links) console.log(`  ${byTitle.get(link.source)} ──▶ ${byTitle.get(link.target)}`);
    const degree = new Map(graph.nodes.map(n => [n.id, 0]));
    for (const l of graph.links) { degree.set(l.source, degree.get(l.source) + 1); degree.set(l.target, degree.get(l.target) + 1); }
    console.log('\n度数分布：');
    for (const n of [...graph.nodes].sort((a, b) => degree.get(b.id) - degree.get(a.id))) {
      console.log(`  ${String(degree.get(n.id)).padStart(2)}  ${byTitle.get(n.id)}`);
    }
    const isolated = graph.nodes.filter(n => degree.get(n.id) === 0);
    console.log(isolated.length ? `\n⚠️ 孤立节点：${isolated.map(n => byTitle.get(n.id)).join('、')}` : '\n✅ 无孤立节点');
    return;
  }

  if (!process.env.MONGO_URI) { console.error('❌ .env 里没有 MONGO_URI'); process.exit(1); }
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

  const User = require('../models/User');
  const KnowledgePoint = require('../models/KnowledgePoint');
  const { buildKnowledgeGraph } = require('../services/knowledgeGraph');

  const user = await User.findOne({ email: EMAIL });
  if (!user) { console.error(`❌ 找不到账号 ${EMAIL}`); await mongoose.disconnect(); process.exit(1); }
  console.log(`账号：${user.email} / ${user.username} / _id=${user._id}\n`);

  const existingTitles = new Set((await KnowledgePoint.find({ user: user._id }).select('title')).map(p => p.title.trim()));
  const created = [], skipped = [];
  for (const note of NOTES) {
    if (existingTitles.has(note.title)) { skipped.push(note.title); continue; }
    const kp = await KnowledgePoint.create({
      user: user._id, title: note.title, content: note.content,
      contentFormat: 'markdown', status: note.status, reviewList: note.reviewList,
    });
    created.push(kp);
    console.log(`  ＋ ${note.title}  [${note.status}${note.reviewList ? ' · 待复习' : ''}]`);
  }
  console.log(`\n新建 ${created.length} 篇，按标题跳过 ${skipped.length} 篇${skipped.length ? `（${skipped.join('、')}）` : ''}`);

  // 向量索引：AI 问答要用；知识图谱 / 知识地球不需要，所以默认跳过，加 --index 才执行
  if (DO_INDEX) {
    const vectorStore = require('../services/vectorStoreService');
    // 按标题把本次涉及的笔记全部取回（包含之前已存在而被跳过的），
    // 否则第二次跑 --index 时 created 为空，会一篇都不索引。
    const targets = await KnowledgePoint.find({ user: user._id, title: { $in: NOTES.map(n => n.title) } });
    console.log(`\n正在写入向量索引（${targets.length} 篇）…`);
    for (const kp of targets) {
      try { const r = await vectorStore.upsert(kp); console.log(`  ✓ ${kp.title} → ${r.state}`); }
      catch (err) { console.log(`  ✗ ${kp.title} → ${err.message}`); }
    }
    try { await vectorStore.drain(); } catch { /* 队列已空 */ }
  } else if (created.length || skipped.length) {
    console.log('\n（未写向量索引：图谱与地球已可用；要让 AI 问答检索到，加 --index 重跑，或在「私有知识库」里点同步。）');
  }

  const full = await KnowledgePoint.find({ user: user._id })
    .select('_id title content contentFormat status reviewList createdAt').lean();
  const graph = buildKnowledgeGraph(full);
  const degree = new Map(graph.nodes.map(n => [n.id, 0]));
  for (const l of graph.links) {
    degree.set(l.source, (degree.get(l.source) || 0) + 1);
    degree.set(l.target, (degree.get(l.target) || 0) + 1);
  }
  console.log(`\n═══ 图谱现状：${graph.nodes.length} 个节点 / ${graph.links.length} 条航线 ═══`);
  const byId = new Map(graph.nodes.map(n => [n.id, n]));
  const rows = [...graph.nodes].sort((a, b) => degree.get(b.id) - degree.get(a.id));
  for (const n of rows) {
    const outs = graph.links.filter(l => l.source === n.id).map(l => byId.get(l.target)?.name);
    console.log(`  ${String(degree.get(n.id)).padStart(2)} 度  ${n.name}`);
    if (outs.length) console.log(`         ↳ 指向：${outs.join('、')}`);
  }
  const mastered = graph.nodes.filter(n => n.status === 'mastered').length;
  const review = graph.nodes.filter(n => n.status !== 'mastered' && n.reviewList).length;
  console.log(`\n地标配色分布：已掌握(绿) ${mastered} · 待复习(琥珀) ${review} · 学习探索(蓝) ${graph.nodes.length - mastered - review}`);

  await mongoose.disconnect();
})().catch(async err => { console.error('❌ 失败：', err.message); await mongoose.disconnect().catch(() => {}); process.exit(1); });
