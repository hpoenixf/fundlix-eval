# 在本地核对 Fundlix 2.0 的记录

以下命令在 Eval 源码根目录运行，使用 Node.js 22+。样例均为虚构数据。报告写到标准输出。真实输入请放在仓库外，仅在本地处理，尤其要保管好原答摘要、复核引文和试用记录。这些命令不调用模型、不派发任务，也不改变发布规则。

```sh
out=$(mktemp -d)
node analysis/roadmap/review.mjs examples/roadmap/review-input.json
node examples/roadmap/pension-export.mjs > "$out/pension.json"
node analysis/roadmap/pension.mjs "$out/pension.json"
node analysis/roadmap/nav.mjs examples/roadmap/nav.json
node analysis/roadmap/readers.mjs examples/roadmap/readers.json
node --test test/recovery-handoff.test.mjs
```

## 开放题怎么判

[复核模板](../../examples/roadmap/review-input.json)只填了第一题，得到 3/4，剩余七题缺答。answers 每题一条，answerSha256 是原答字节的 SHA-256。votes 中每票绑定同一摘要和[题卡](../../examples/roadmap/review-2.0-v1.json)文件摘要。reviewer 用独立的匿名编号，四项 checks 按题卡原序填写，最后是 veto。value 为 true、false 或 null，分别表示成立、不成立、待核。已判项要在 basis 保留引文。

两票逐项一致才计分。确认否决时单列 blocked。有分歧时另由第三人将完整裁决按同一格式放入 decisions，保留 votes。公开行的 initial 和 decision 都按四项检查、否决排列。工具只能核对编号和摘要的一致性，盲审及身份独立性由组织者确认。

## 停存和净值

- 两份入口导出必须沿用相同基线。金额单位为元，月份从 1 开始，delta 是原方案比停存方案多出的本金。funds 报告各月错误。write 另查取消前后已确认方案的版本、内容摘要和期间写入记录。完整记录确认为空时用 writes 空数组，未取得日志时省略该字段。即使最终恢复原值，期间写入仍算失败。
- [净值模板](../../examples/roadmap/nav.json)用 UTC 秒级时间，source 表示独立原始来源。只取截至 asOf 已可用的最新快照。将 asOf 改成 2026-05-02T10:00:00Z 可看到 a2。live 表示该时点有正常来源记录，cache、timeout 和 missing 分别代表历史缓存、超时和无观测。三位显示须标明 half-up，四位比较容差为 0.0001 元。rawEqual 保留未知。示例不能证明数据授权或来源的实际独立性。

## 运行交接

```sh
node analysis/roadmap/handoff.mjs "$CANDIDATE_DIR" "$RECORDS_JSON"
```

第一个参数是[候选目录](../../docs/candidate.md)，包含 freeze.json 和 batch。第二个参数可省略，内容为 JSON 数组。每行从 freeze.json 取 candidateSha、frozen，从 batch/tasks.json 取 caseId、runId。kind 为 bill 时附该 Run 的累计金额 fen（整数分，包含明确的零），同一 Run 的金额必须一致。kind 为 unsubmitted 时需要独立的未提交证据。没有记录的题保留 unknown，待核或未知的费用均占位，只有全部明确时才有 totalFen。该报告不授予补发权限。 历史无 schema 和 @2 计划保持十题口径；@3 使用冻结计划的 10、20 或 30 题，不根据缺失记录缩小分母。未知或不合规计划版本拒绝核算。

## 读者试用

复制[试用模板](../../examples/roadmap/readers.json)中一行即可开始记录。固定 sample 和 version，person 用稳定的匿名编号，attempt 从 1 连续递增。developer 表示参与开发，hint 表示本次得到提示，ran、located、explained 分别记录运行成功、找到出处和解释依据。后两项未观察时填 null。blocker 取 installation、startup、source、explanation 或 null。

每位外部读者只计一次，首次就接受帮助者单列 guidedOnly。接受提示后再次成功仍按指导后成功计算。样例有五人独立尝试，三人独立复现，两人经指导成功。meetsCounts 只检查人数，无法证明这些人真实存在。
