# What monitoring would add to the bill

**Planning estimate · December 10, 2026 · USD · US East (N. Virginia)**

Start at **$0 in new cloud resources** for the local rehearsal. Prefer an existing trusted separate machine if it has spare capacity and a secure route. Otherwise use **about $17/month** as the starting infrastructure estimate for an isolated 2 GiB pilot on existing private networking. Allow **about $32/month** for 4 GiB if measurement warrants it. These figures exclude staff time and the extras below. Cole has not selected a host or authorized spending.

[Deployment and rollback](monitoring-deployment.md) · [Open the calculator from a checkout](demos/observability/deployment/index.html)

![Illustrative costs and editable assumptions](demos/observability/deployment/costs.png)

## Compare incremental monthly charges

Assume Linux x86 shared tenancy, On-Demand, 730 hours, one region, standard gp3 performance and no credits or discounts. A new host has **20 GB total** gp3 including its boot volume. Check space after OS, image and update overhead. Prices exclude the existing league bill. The calculator rounds only after summing.

| Placement | Compute | Added storage | Monthly subtotal | Decision |
| --- | ---: | ---: | ---: | --- |
| Local review or existing separate machine with capacity, disk and connectivity | $0 | $0 | **$0.00** | Existing hardware, electricity and staff time still matter. |
| Existing league host, spare CPU/RAM, add 10 GB gp3 | $0 | $0.80 | **$0.80** | $0 with enough existing disk. Shares the app’s outage and build pressure. Measure first. |
| Separate t3.small, 2 GiB | $15.18 | $1.60 | **$16.78** | Small pilot. Verify OS overhead and sustained CPU credits. |
| Separate t3.medium, 4 GiB | $30.37 | $1.60 | **$31.97** | More memory if the small pilot is tight. Both sizes have two burstable vCPUs. |

One billed public IPv4 adds **$3.65/month**, taking the two new-host cases to **$20.43** and **$35.62**. An address is optional and grants no permission to expose dashboards. Equivalent annual private-host estimates are $201.41 and $383.62 using unrounded monthly costs. If the league instance itself requires resizing, price the actual old-to-new hourly difference separately. No current SKU or available free disk is assumed.

## Inputs and sources

* [AWS regional price list, December 10 snapshot, large CSV](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/20261210203656/us-east-1/index.csv). Filter OnDemand, USD and the hourly Linux shared rows effective December 1. SKU `QA3NBPZEQKZ2K9AR` is $0.0208/hour and `NN4EGUUQRWVYP98C` is $0.0416/hour. The [T3 overview](https://aws.amazon.com/ec2/instance-types/t3/) displays slightly higher figures. Using its $0.0209 and $0.0418 would add roughly seven and fifteen cents monthly. Refresh the regional quote before approval.
* [EBS pricing](https://aws.amazon.com/ebs/pricing/) and regional SKU `JG3KUJMBRGHV3N8G` give $0.08 per provisioned gp3 GB-month. Example small host calculation is `730 × 0.0208 + 20 × 0.08 = 16.784`. Storage bills while provisioned, even if compute stops. Include all root and data volumes, extra performance and any snapshots.
* [VPC pricing](https://aws.amazon.com/vpc/pricing/) lists public IPv4 at $0.005/hour. A **new** single-AZ public NAT gateway at the illustrative $0.045/hour plus its IPv4 adds $36.50/month before $0.045/GB processing and transfer. A private small monitor behind that new gateway would start at **$53.28/month**. Do not add a dedicated NAT and a monitor public address by default. Check existing egress, Systems Manager endpoints, DNS, image pulls and alert delivery first. New interface endpoints can also have hourly and data charges.
* [EC2 transfer and CPU pricing](https://aws.amazon.com/ec2/pricing/on-demand/) covers private same-AZ traffic, cross-AZ charges and Unlimited surplus credits. The estimates assume direct same-AZ private scraping. For ordinary cross-AZ EC2 traffic, allow $0.01/GB at each end, about $0.02 per GB transferred in either direction. Count both directions once. Linux T3 Unlimited surplus is $0.05 per vCPU-hour. Same-AZ placement shares an outage domain. Keep the independent probe elsewhere.
* There is no required hosted monitoring subscription in this design. Add quotes for external availability checks, alerts or SMS, backup and restore, certificate and secret management, internet transfer, security controls, paid runner minutes, support and tax as applicable. The demo receiver sends nothing. A zero entry for an unpriced item means **excluded**, never guaranteed free.

## Volume and labor sensitivity

One target at a 30-second interval produces 86,400 scrapes per 30 days. At an illustrative 32 KiB response that is about 2.83 decimal GB before transport overhead and compression, or about $0.06 across two charged AZ endpoints. Measure actual bytes. With 400 retained target samples per scrape the ceiling is 1.152 million per day, plus Prometheus-generated series. Seven days or 512 MB of blocks limits retention. WAL, head, compaction, logs, images and backups sit outside that block limit. Keep 2 GiB of additional working room and watch actual growth. No remote log ingestion or click warehouse is priced.

For planning only, allow **8–16 engineering hours once** for private access, hardening, release integration, drills and operator handoff if networking already exists. Allow **1–2 hours/month** for patches, checking delivery and reviewing capacity, plus incidents. At an illustrative $50/hour this adds $400–800 once and $50–100/month. A private small pilot then represents roughly **$67–117/month** including routine labor, before other extras. Volunteer time may have no cash charge. Replace these assumptions with the operator’s estimates. New networking or identity integration needs a separate estimate.

Approve a ceiling only after confirming placement, peak headroom, ingress and egress, external coverage, an owner and the actual rates. Review the first bill and compare measured resource use against the [stop rules](monitoring-deployment.md).
