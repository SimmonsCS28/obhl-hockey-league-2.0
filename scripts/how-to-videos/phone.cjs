/** A phone-sized frame around a page, and an email the way a phone shows it. For the videos about things people do on their phones. */
const phoneWith = (link) => `<!doctype html><style>
    body { margin: 0; height: 711px; display: grid; place-items: center; background: radial-gradient(circle at 50% 40%, #1d2736, #090c12 70%); }
    div { padding: 9px; border-radius: 34px; background: #05070a; box-shadow: 0 0 0 2px #3a4453, 0 24px 60px rgba(0, 0, 0, .6); }
    iframe { display: block; width: 390px; height: 668px; border: 0; border-radius: 26px; background: #0b0e14; }
</style><div><iframe src="${link}"></iframe></div>`;

const inbox = ({ subject, html }) => `<!doctype html><meta name="viewport" content="width=device-width"><style>
    body { margin: 0; background: #fff; font-family: Arial, Helvetica, sans-serif; } h1 { margin: 0; padding: 22px 16px 12px; font-size: 21px; line-height: 1.25; color: #1a1d21; }
    header { display: flex; gap: 10px; align-items: center; margin: 0 16px 18px; padding-bottom: 14px; border-bottom: 1px solid #e4e7eb; font-size: 14px; color: #5b636b; }
    header i { display: grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: #1a1d21; color: #f6a91c; font: bold 15px Arial; } header b { display: block; color: #1a1d21; }
    main { padding: 0 8px; }
</style><h1>${subject}</h1><header><i>O</i><span><b>OBHL</b>to me</span></header><main>${html}</main>`;

module.exports = { phoneWith, inbox };
