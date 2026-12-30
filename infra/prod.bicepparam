using './main.bicep'

// Fill these in before the first deployment. See docs/Deployment Guide.md, step 4.
// Nothing in this file is secret; secrets go in Key Vault (step 6).

// Microsoft Entra group whose members can administer the database in an emergency
param dbAdminGroupObjectId = 'bc9298d7-cfe5-4c8f-a43c-79a6c0542e7b'
param dbAdminGroupName = 'Timetrack DB Admins'

// age PUBLIC key (post-quantum, starts with age1pq1...). The private key stays offline.
param backupAgeRecipient = 'age1pq17aghdq6vgeq2zh04xcwfyjfqqfmhuspz34g4cselvl8h7wuvnncqlgt92a34yv6rtj6hxgwt62xqmd5s2jguq7qcy6639x458makhrspwaykynw3c94zqz6zy7kpugmcs4h4yqmslvg8qw5etughhd6sdveu8pd8jejyd7w9ry3k9ufnqqtk9zpay74lej2fz372lj5qkekdst5f3f8jsm96whxqm9nzgtlqjct2m2dr2fq8pjphmsnczzqq5s6q22rfd2rq3gnhyhyjjcyk3smuwfcy7uz8mj3vefy48k43c0zxz52vver8ud66skpp02fk03pnd3yr7fkga3ffylt8eq288r6x3d2qp2wdj8ahm9fqnsy6j4f6vj7p7vt7jwy3rsq3fnvepppw38xzu8pe7uyuwakfqzlln98kz7h6ajrz6eff8j9mh84jw7u68zhj56jfrywr4s0vwu0wrt0m5z2jzvd40mpvme6tnulp5y0dwjxx5w9xhdd4d7whx3q3tqjg622rl4cjalccaecrc87jt897n3dqyyqazgq8e4hypte24naa2cs89tx22mjpv5jqzwsqq7cz8ssvje3l68mpmf4pnhuzq42qup2999elwtvkdfd98vhzjejzrsn9d52c77cnmektwvhlvdejcf4xn7yndagcdaxsvgvhqdudw98v4qm4cyr3h8kfxactjmfk6jt8hyru7kr3uzgsjsqf56qdvujw7d4zywvg4kyrfqfphwk6c5wws4sypdrqtzmpkgtej7r6d2w7rj25hv3u0yacx52pk9hlfgmeujxf59rmgmf2fpjp4fklafqampryqhpmau2h5yl0wkqutzls8u3mkc9gjhnzgf9jceqf9dpm5qnd4quxvyynvmask5f5yjf0wcykas2se04c0yp539jr6sfqrsudajc94wpnrrlzwsjxly68z9ey9hecsrqzjj8pcq67xf30jg4rtejfnv0gxgv7ynqv72axugrz5n2sa7e5zrx5x5v3rdly292qqdexdjkjkuq5cr2hk94fkjnecds938npxsshs2qg5j0pcvmueep4y28yn8serww4q3enpqqf8hcrwzjrj8nc9fumdgu4epdfhxncz2ygf5c79xx72e6adyruteg6up9uy92uhwhzjkmhf42tu5s5ugc8qgswszflmdlencutjz654jcjwzut5w428xuu862z6eajyuffsqz4ezn8c252v3pwgwxvgvkpsxajvmj7qxgph599aue2rxungkuq0de9w348gsww453pfltnthw48854zvczqawgu3ekenaxjm5jsauhzxkstst28gw9vulh35a022krdpqtlsv6px3m8x290jr5s7ae6u3jrzcufc5t6x9yt2nevemeqjvkl4elxnp3wkwmgnm532adqj62nxnz9ycy0h4ywd4h0z6xdjs522etfxpke6ayvn2npg9wx60ejd2jd24ck978pyrhgkszq7adnj4t6wwv6e0jv7npc5r55dskp6ng8gpq5nagr0va5u32ljc3fzc357skhgwzqvw783ry6qkxw7g6fhy96t9tdl8pwz3223s93ucfaknj8yvptuvy23wc795tswpfetgtmngnyksrx853qk3v5xj5xlejf4qrx3ndw8le7x3jtk6yvyeh6uxsr4rxwztc25asmkjfu26mrxmfv8hl5f4xuaujqe304aey454m92zdsnxzg2pklquahveruv75hf5x5sw56p570aayxu49qa7v0nzyw44evx3eudj7dmepwj0n4288yp22mx38x46x56zc5flphsl2qnz6qp2jl2qv88f6k3lz8s2jh7nc77uc9nav5lwcfhytdh0zqqtleewhkc7d772j5zcaw75kg85heh2xrxx24qrwx9ld7s4t82eycz3grn332yh9y339'

// Where failure alerts go (a shared mailbox is best)
param alertEmail = '<ops mailbox>'

// The first person who can sign in. They add everyone else.
param firstAdminEmail = '<your Microsoft 365 email>'
param firstAdminName = '<First Last>'

// Optional: offsite backup copy at a second provider (S3-compatible, object lock on).
// Leave both empty to skip; the Azure backup copies still run.
param offsiteS3Bucket = ''
param offsiteS3Endpoint = ''

// Optional: weekly CSV export to SharePoint. Leave empty to skip.
param sharepointSiteId = ''
param exportGraphClientId = ''

// Optional: your own web address once a custom domain is set up (step 12)
param publicUrl = ''

// The one person who can open Costs. Add the address in your own copy of this file only: this repository is public.
param ownerEmail = ''

// Extras, off until set up. See "Auto, Dext and payroll email" and "QuickBooks Online" in the Deployment Guide.
param autoModel = ''
param quickbooks = false

// Set to true for the second pass (step 9), or pass -p deployWorkloads=true
param deployWorkloads = false
