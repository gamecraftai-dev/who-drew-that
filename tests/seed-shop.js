process.env.ACCTS_FILE='/tmp/tsS.json'; const A=require('/tmp/wdt/accounts.js');
for (const [u,c] of [['shopper',700000],['poorguy',100],['Crimson_2009',0]]) { const r=A.signup({user:u,pass:'test123',city:'x',country:'y',age:20}); A.acct(A.key(u)).coins=c; }
setTimeout(()=>process.exit(),800);
