const paginatedList = async (Model, req, res) => {
  const page = req.query.page || 1;
  const limit = parseInt(req.query.items) || 10;
  const skip = page * limit - limit;

  const { sortBy = 'enabled', sortValue = -1, filter, equal } = req.query;
  // req.query values are always strings (e.g. "-1"), but Mongoose's sort()
  // does a strict === check against the numbers 1 / -1, so a numeric string
  // is silently rejected with "Invalid sort value" — normalize it here.
  const sortDirection = Number(sortValue) === 1 ? 1 : -1;

  const fieldsArray = req.query.fields ? req.query.fields.split(',') : [];

  let fields;

  fields = fieldsArray.length === 0 ? {} : { $or: [] };

  for (const field of fieldsArray) {
    fields.$or.push({ [field]: { $regex: new RegExp(req.query.q, 'i') } });
  }

  // Build filter condition safely: reject MongoDB operators in values
  let filterCondition = {};
  if (filter && equal !== undefined) {
    if (typeof equal === 'object') {
      return res.status(400).json({
        success: false,
        result: [],
        message: 'Invalid filter value',
      });
    }
    filterCondition = { [filter]: equal };
  }

  //  Query the database for a list of all results
  // optional ?createdFrom= / ?createdTo= (ISO) — a dashboard card opening this
  // list for the same date range it counted (2026-12-06); bad dates ignored
  const range = {};
  const cf = req.query.createdFrom ? new Date(req.query.createdFrom) : null;
  const ct = req.query.createdTo ? new Date(req.query.createdTo) : null;
  if (cf && !Number.isNaN(cf.getTime())) range.$gte = cf;
  if (ct && !Number.isNaN(ct.getTime())) range.$lte = ct;
  const createdCond = Object.keys(range).length ? { created: range } : {};

  const resultsPromise = Model.find({
    removed: false,
    ...filterCondition,
    ...fields,
    ...createdCond,
  })
    .skip(skip)
    .limit(limit)
    .sort({ [sortBy]: sortDirection })
    .populate()
    .exec();

  // Counting the total documents
  const countPromise = Model.countDocuments({
    removed: false,
    ...filterCondition,
    ...fields,
    ...createdCond,
  });
  // Resolving both promises
  const [result, count] = await Promise.all([resultsPromise, countPromise]);

  // Calculating total pages
  const pages = Math.ceil(count / limit);

  // Getting Pagination Object
  const pagination = { page, pages, count };
  if (count > 0) {
    return res.status(200).json({
      success: true,
      result,
      pagination,
      message: 'Successfully found all documents',
    });
  } else {
    return res.status(203).json({
      success: true,
      result: [],
      pagination,
      message: 'Collection is Empty',
    });
  }
};

module.exports = paginatedList;
