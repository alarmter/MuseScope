# MuseScope 回响

**深度学习课程大作业　/　V5.0 RC11　/　PyTorch**

同一段旋律换了主唱，还能在歌里找到它吗？在 MuseScope 中，听众可以标记喜欢的片段，找到另一处呼应，再通过同步试听和单独静音某一声部，比较唱法与编曲。

**[运行 30 组在线推理](https://alarmter.github.io/MuseScope/)**　·　[查看 360 条测试](https://alarmter.github.io/MuseScope/results.html)　·　[展示 PDF](docs/MuseScope-Public.pdf)　·　[下载 PPTX](https://github.com/alarmter/MuseScope/raw/main/docs/MuseScope-Public.pptx)

网页版使用预置的合成数值特征，直接在浏览器运行，不需要上传文件。下图中的新歌导入、分轨和同步试听依赖原机研究环境。

![在《夜的第七章》中比较原段、传统候选和 RC11 推荐位置](docs/compare.png)

## 第一次体验

1. 打开[在线推理页](https://alarmter.github.io/MuseScope/)，点击「运行 30 组测试」。三组冻结网络对已有候选打分。180 次查询中，首位命中 115/120，无目标误报 11/60。
2. 选择「只看错例」。在 new_eval_5 中，F 没有完整匹配，系统仍推荐了 D。
3. 另开[课堂测试页](https://alarmter.github.io/MuseScope/results.html)，搜索 G34-Q4，再看 G26-Q6。前者把正确答案从第二位提到第一位，后者展示了误报。

两页使用不同批次。第一批可以现场运行，第二批展示冻结的逐条预测，数字不能合并。

## 课堂实验

60 组合成场景各有 6 个查询，组内共享素材。首位命中率提高 **25 个百分点**，同时无目标误报率上升 **6.67 个百分点**。这些数据描述受控实验，不能直接外推到真实曲库。

| 方法 | 首位命中 | 前三命中 | 无目标误报 |
| --- | ---: | ---: | ---: |
| 传统特征融合 | 154/240（64.17%） | 160/240 | 27/120（22.50%） |
| RC11 | 214/240（89.17%） | 218/240 | 35/120（29.17%） |

### 离线复核

下载 [main 分支代码包](https://github.com/alarmter/MuseScope/archive/refs/heads/main.zip) 并解压。在根目录用 Python 3.10 或更新版执行以下命令，无需第三方依赖。

~~~sh
python verify.py
~~~

预期末行是 **PASS 360 + 36**。脚本从预测列复算结果，并检查 [36 条备查样本](MuseScope-RC11答辩测试记录.csv) 与原表是否一致。也可以用 Edge 或 Chrome 打开解压目录内的 [30 组现场核验](outputs/MuseScopeV5-RC11/课堂演示/30组现场核验.html) 和 [逐项核验](outputs/MuseScopeV5-RC11/收尾核验/逐项核验.html)。

## RC11 如何找到呼应

~~~mermaid
flowchart LR
  Q[片段对] --> A[31 维局部对齐]
  Q --> B[33 维结构与音高]
  A --> X[16 维表示 a]
  B --> Y[16 维表示 b]
  X --> F[拼接两路表示及逐元素乘积]
  Y --> F
  X --> D[对齐分]
  F --> M[融合分]
  D --> M
  M --> R[候选排序与拒识]
  D --> R
~~~

[训练代码](outputs/MuseScopeV5-RC11/fit11.py) 同时优化分类、排序与拒识。每个网络有 5,330 个参数，三个随机种子各更新 180 步。[推荐策略](outputs/MuseScopeV5-RC11/decision11.py) 还考虑邻近片段和音高质量。详细参数和复现范围见[模型说明](docs/MODEL.md)。

![三个随机种子下的实际训练记录](docs/training.png)

## 从试听中发现的局限

《夜的第七章》中，RC11 推荐 03:15。听者将起点向后移动约 2.5 秒，才对齐两种演绎。《七里香》中，静音「其他」后听者感到副歌前的铺垫减弱，但吉他轨仍有弦乐残留。两个案例是个人复听记录，未做多人盲测。

![全曲拆听界面，展示声部静音与独听](docs/stems.png)

## 项目说明

本项目是深度学习课程方向二的作品。项目组确定目标、选择样本、复听并修订结论，Codex 协助实现、运行实验和整理材料。[版本与第三方说明](docs/NOTICES.md) 记录了公开范围和素材来源。原始 [RC11 归档](https://github.com/alarmter/MuseScope/releases/tag/v5.0.0-rc.11) 保持不变。

QAQ
